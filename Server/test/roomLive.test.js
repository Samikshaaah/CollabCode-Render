const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");

// Run from Server. Only the synthetic exercise leaves the local test environment.
test("live shared exercise from registration through three hints and a passing fix",
    {skip:process.env.LIVE_ROOM !== "1"}, async t => {
    const { MongoMemoryServer } = require("mongodb-memory-server-core");
    const db = await MongoMemoryServer.create();
    t.after(async () => { await mongoose.disconnect(); await db.stop(); });
    await mongoose.connect(db.getUri());
    process.env.JWT_SECRET = randomUUID();
    const server = require("../index");
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    const url = "http://127.0.0.1:" + server.address().port + "/api/";
    async function participant(name) {
        let cookie = "";
        async function call(path, body) {
            const response = await fetch(url + path, {
                headers:{cookie, "Content-Type":"application/json"},
                method:body ? "POST" : "GET", body:JSON.stringify(body)
            });
            const data = await response.json();
            assert.ok(response.ok, data?.error || data?.message || path);
            if (path === "auth/login") cookie = response.headers.get("set-cookie").split(";")[0];
            return data;
        }
        const user = {name,email:name+"@example.invalid",password:randomUUID()};
        await call("auth/register", user);
        await call("auth/login", user);
        return call;
    }
    const alice = await participant("alice");
    const bob = await participant("bob");
    const {roomId} = await alice("rooms/create",{});
    await bob("rooms/join",{roomId});
    const path = "debug/" + roomId;
    const task = {lang:"Python",code:"a=[10,20,30]\nprint(a[3])", share:true,
        problem:"Print the last item of this list.", cases:[{input:"",expected:"30"}]};
    const first = await alice(path+"/tests/run",task);
    assert.equal(first.failedCase,1);
    for (const seen of [0,1,2]) {
        const participant = seen === 1 ? bob : alice;
        const result = await participant(path+"/hints/next", {seen,sessionId:first.sessionId,consent:true});
        assert.ok(result.hint && result.source);
        assert.equal(result.level,seen+1);
        console.log(result.level,result.source.id,result.hint);
        assert.equal((await bob(path)).hints.length,seen+1);
    }
    const pass = await bob(path+"/tests/run",{...task,code:"a=[10,20,30]\nprint(a[-1])",
        previousSessionId:first.sessionId,seen:3});
    assert.equal(pass.passed,1);
    assert.equal(await alice(path),null);
});
