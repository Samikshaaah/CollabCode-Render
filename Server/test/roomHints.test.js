const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Session = require("../models/HintSession");
const Room = require("../models/Room");
const User = require("../models/user");
const notes = require("../knowledge/embeddings.json").documents;

test("room hints use a unique room key and automatic expiry", () => {
    assert.equal(Session.schema.path("_id").instance, "String");
    assert.ok(Session.schema.indexes().some(([key, options]) =>
        key.expiresAt === 1 && options.expireAfterSeconds === 0));
});

// Opt in with ROOM_HINTS_MONGO=1 and mongodb-memory-server-core on NODE_PATH.
// Never connect this test to the application database.
test("two participants share ordered hints across reconnects, failures and expiry",
    {skip: process.env.ROOM_HINTS_MONGO !== "1"}, async t => {
    const { MongoMemoryServer } = require("mongodb-memory-server-core");
    const { io } = require(require.resolve("socket.io-client", {paths:[__dirname + "/../../Client"]}));
    const db = await MongoMemoryServer.create();
    t.after(async () => { await mongoose.disconnect(); await db.stop(); });
    await mongoose.connect(db.getUri());
    await Session.init();
    const roomId = randomUUID();
    const [alice, bob, outsider] = Array.from({length:3}, () => new mongoose.Types.ObjectId().toString());
    await Room.create({roomId, createdBy:alice, participants:[alice, bob]});
    t.mock.method(User, "findById", async id => ({_id:id,name:id}));
    process.env.JWT_SECRET = randomUUID();
    process.env.JUDGE0_BASE_URL = "https://ce.judge0.com";
    process.env.GEMINI_API_KEY = "simulated";
    const server = require("../index");
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const host = "http://127.0.0.1:" + server.address().port;
    const cookie = userId => "token=" + jwt.sign({userId}, process.env.JWT_SECRET);
    const peer = io(host, {transports:["websocket"], extraHeaders:{cookie:cookie(bob)}});
    t.after(() => { peer.disconnect(); server.close(); });
    function event(name) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("Missing " + name)), 4000);
            peer.once(name, data => { clearTimeout(timer); resolve(data); });
        });
    }
    const joined = event("joined-room");
    peer.emit("join-room", {roomId});
    await joined;
    const http = global.fetch;
    async function request(user, path = "", body, expected = 200) {
        const response = await http(host + "/api/debug/" + roomId + path, {
            method:body ? "POST" : "GET", headers: {cookie:cookie(user), "Content-Type":"application/json"},
            body:JSON.stringify(body)
        });
        const data = await response.json();
        assert.equal(response.status, expected, JSON.stringify(data));
        return data;
    }
    let output = "3", calls = 0, retrievals = 0;
    let unblock, started;
    const generating = new Promise(resolve => { started = resolve; });
    const gate = new Promise(resolve => { unblock = resolve; });
    t.mock.method(global, "fetch", async (url, opts) => {
        if (url.startsWith("https://ce.judge0.com/")) {
            if (output === null) return new Response(null, {status:502});
            return Response.json(opts.method === "POST" ? {token:"example"} :
                {status:{id:3}, stdout:Buffer.from(output).toString("base64")});
        }
        if (url.endsWith(":embedContent")) {
            retrievals++;
            return Response.json({embedding:{values:notes[1].vector}});
        }
        calls++;
        started();
        await gate;
        const text = JSON.stringify({sourceId:notes[1].id, hint:"What happens at step " + calls + "?"});
        return Response.json({candidates:[{finishReason:"STOP", content:{parts:[{text}]}}]});
    });
    const run = {lang:"Python", code:"print(3)", problem:"Sum integers 1 through 3", share:true, cases:[{input:"",expected:"6"}]};
    const tests = "/tests/run", next = "/hints/next";
    await request(outsider, "", undefined, 403);
    await request(outsider, tests, run, 403);
    await request(alice, tests, {...run, share:false}, 400);
    assert.equal(await request(alice), null);
    const changed = event("room-hints-changed");
    const first = await request(alice, tests, run);
    assert.deepEqual(await changed, {roomId});
    assert.equal(first.code, run.code);
    const click = {sessionId:first.sessionId, consent:true, seen:0};
    await request(outsider, next, click, 403);
    await request(bob, next, {...click,consent:false}, 400);
    const broadcast = event("room-hints-changed");
    const pending = request(alice, next, click);
    await Promise.race([generating, pending.then(() => assert.fail("No generation"))]);
    try {
        await request(bob, next, click, 409);
    } finally { unblock(); }
    assert.equal((await pending).level, 1);
    await broadcast;
    assert.equal((await request(bob, next, click)).level, 1);
    assert.equal(calls, 1);
    await mongoose.disconnect();
    await mongoose.connect(db.getUri());
    const restored = await request(bob);
    assert.equal(restored.hints.length, 1);
    assert.ok(Date.parse(restored.expiresAt) > Date.parse(first.expiresAt));
    assert.equal(restored.documents, undefined);
    // Simulate a server stopping with a lease still recorded.
    await Session.updateOne({_id:roomId}, {$set:{lockId:"old", lockUntil:new Date(0)}});
    assert.equal((await request(bob, next, {...click,seen:1})).level, 2);
    assert.equal(retrievals, 1);
    const retry = {...run, previousSessionId:first.sessionId, seen:2, code:"\nprint(3)"};
    output = null;
    await request(alice, tests, retry, 502);
    assert.equal((await request(bob)).hints.length, 2);
    output = "3";
    const same = await request(bob, tests, retry);
    assert.equal(same.hints.length, 2);
    await request(alice, next, click, 409);
    const third = await request(alice, next, {...click,sessionId:same.sessionId,seen:2});
    assert.equal(third.level, 3);
    assert.equal(retrievals, 2);
    await request(bob, next, {...click,sessionId:same.sessionId,seen:3}, 400);
    const restart = await request(bob, tests, {...retry,previousSessionId:same.sessionId,restart:true});
    assert.deepEqual(restart.hints, []);
    await request(alice, next, {...click,sessionId:restart.sessionId});
    output = "4";
    const different = await request(bob, tests, {...retry,previousSessionId:restart.sessionId});
    assert.deepEqual(different.hints, []);
    await Session.updateOne({_id:roomId}, {$set:{expiresAt:new Date(0)}});
    assert.equal(await request(bob), null);
    const fresh = await request(alice, tests, run);
    output = "6";
    await request(bob, tests, {...retry, previousSessionId:fresh.sessionId, seen:0});
    assert.equal(await Session.countDocuments(), 0);
});
