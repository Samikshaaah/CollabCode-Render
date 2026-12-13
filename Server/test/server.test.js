const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const jwt = require("jsonwebtoken");
const clientRequire = require("node:module").createRequire(require.resolve("../../Client/package.json"));
const { io } = clientRequire("socket.io-client");
const User = require("../models/user");
const Room = require("../models/Room");
process.env.JWT_SECRET = require("crypto").randomUUID();
process.env.NODE_ENV = "production";
process.env.CLIENT_URL = "https://example.org";
process.env.JUDGE0_BASE_URL = "https://judge0-ce.p.rapidapi.com";
process.env.JUDGE0_API_KEY = "test-only";
const server = require("../index");
const http = global.fetch;
const cookie = "token=" + jwt.sign({userId:"123"}, process.env.JWT_SECRET);
let base;
before(async () => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    base = "http://127.0.0.1:" + server.address().port;
});
after(() => server.close());

function post(body, path = "/compile", token = cookie) {
    return http(base + path, {
        method: "POST",
        headers: { cookie: token, "Content-Type": "application/json", origin: process.env.CLIENT_URL },
        body: typeof body === "string" ? body : JSON.stringify(body)
    });
}
const valid = { lang: "Python", code: "print(1)" };

test("auth, validation and missing credentials", async () => {
    assert.equal((await post(valid, "/compile", "")).status, 401);
    for (const body of ["{", {}, { ...valid, lang: "Ruby" }, { ...valid, code: " " }, { ...valid, input: 3 }]) {
        const response = await post(body);
        assert.equal(response.status, 400);
        assert.ok((await response.json()).error);
    }
    assert.equal((await post({ ...valid, code: "x".repeat(110000) })).status, 413);
    const key = process.env.JUDGE0_API_KEY;
    process.env.JUDGE0_API_KEY = "";
    try { assert.equal((await post(valid)).status, 503); }
    finally { process.env.JUDGE0_API_KEY = key; }
});

test("production public CE submits and polls without forwarding credentials", async t => {
    const originalBase = process.env.JUDGE0_BASE_URL;
    const originalKey = process.env.JUDGE0_API_KEY;
    t.after(() => {
        process.env.JUDGE0_BASE_URL = originalBase;
        process.env.JUDGE0_API_KEY = originalKey;
    });
    delete process.env.JUDGE0_API_KEY;
    const requests = [];
    t.mock.method(global, "fetch", async (url, options) => {
        requests.push([new URL(url).origin, options.method, Object.keys(options.headers)]);
        return Response.json(options.method === "POST" ? { token: "abc" } : { status: { id: 3 } });
    });
    process.env.JUDGE0_BASE_URL = "https://ce.judge0.com.example.org";
    assert.equal((await post(valid)).status, 503);
    const publicUrl = "https://ce.judge0.com";
    process.env.JUDGE0_BASE_URL = publicUrl + "/";
    assert.equal((await post(valid, "/compile", "")).status, 401);
    assert.equal((await post(valid)).status, 200);
    process.env.JUDGE0_API_KEY = "unused-provider-key";
    assert.equal((await post(valid)).status, 200);
    assert.deepEqual(requests, ["POST", "GET", "POST", "GET"].map(method =>
        [publicUrl, method, ["Content-Type"]]));
});

test("network, provider, quota, timeout and invalid token failures", async t => {
    const mock = t.mock.method(global, "fetch", async () => { throw new Error("offline"); });
    assert.equal((await post(valid)).status, 502);
    for (const status of [403, 429, 503, 200]) {
        mock.mock.mockImplementation(async () => Response.json({ secret: "private" }, { status }));
        const res = await post(valid);
        assert.equal(res.status, status === 429 ? 429 : 502);
        assert.doesNotMatch(await res.text(), /private/);
    }
    mock.mock.mockImplementation(async () => { throw new DOMException("timeout", "TimeoutError"); });
    assert.equal((await post(valid)).status, 504);
});

test("simultaneous submissions poll separately and handle wrong answers and memory errors", async t => {
    const polls = {};
    t.mock.method(global, "fetch", async (url, options) => {
        assert.equal(options.headers["X-RapidAPI-Key"], "test-only");
        if (options.method === "POST") {
            const token = Buffer.from(JSON.parse(options.body).stdin, "base64").toString();
            return Response.json({ token });
        }
        const token = new URL(url).pathname.split("/").pop();
        polls[token] = (polls[token] || 0) + 1;
        if (polls[token] < 3) return Response.json({ status: { id: polls[token] } });
        return Response.json({
            status: { id: Number(token) },
            stdout: Buffer.from("  " + token + "\n").toString("base64"),
            stderr: token === "11" ? Buffer.from("MemoryError").toString("base64") : null
        });
    });
    const results = await Promise.all(["3","4","11"].map(async input => (await post({ ...valid, input })).json()));
    assert.equal(results[0].output, "  3\n");
    assert.match(results[1].error, /Wrong Answer/);
    assert.match(results[2].error, /Memory Limit Exceeded/);
});

test("retries a transient result failure without a second submission", async t => {
    let submissions = 0;
    let reads = 0;
    t.mock.method(global, "fetch", async (url, options) => {
        if (options.method === "POST") {
            submissions++;
            return Response.json({ token: "abc" });
        }
        if (++reads === 1) return new Response(null, { status: 503 });
        return Response.json({ status: { id: 3 } });
    });
    assert.equal((await post(valid)).status, 200);
    assert.equal(submissions, 1);
    assert.equal(reads, 2);
});

test("registration, login, session and logout with stubbed database", async t => {
    const account = { name: "Tester", email: "test@example.org", password: "test-only" };
    let saved;
    t.mock.method(User, "findOne", async () => saved);
    t.mock.method(User, "create", async data => (saved = { ...data, _id: "123" }));
    t.mock.method(User, "findById", id => ({ select: () => ({ _id: id, name: saved.name }) }));
    assert.equal((await post(account, "/api/auth/register", "")).status, 201);
    assert.notEqual(saved.password, account.password);
    const login = await post(account, "/api/auth/login", "");
    assert.equal(login.status, 200);
    const session = login.headers.get("set-cookie");
    assert.match(session, /HttpOnly; Secure; SameSite=Lax/);
    const token = session.split(";")[0];
    const me = await http(base + "/api/auth/me", { headers: { cookie: token } });
    assert.equal((await me.json()).user._id, "123");
    const logout = await post({}, "/api/auth/logout", token);
    assert.match(logout.headers.get("set-cookie"), /^token=;/);
});

test("production routes and cookie protected rooms with stubbed database", async t => {
    for (const path of ["/", "/editor/abc", "/login", "/register"]) {
        const response = await http(base + path);
        assert.equal(response.status, 200);
        assert.match(await response.text(), /id="root"/);
    }
    assert.equal((await http(base + "/api/auth/me")).status, 401);
    t.mock.method(Room, "create", async data => data);
    t.mock.method(Room, "findOne", async () => ({ _id: "abc" }));
    t.mock.method(Room, "updateOne", async () => ({}));
    t.mock.method(User, "findById", async () => ({ _id: "123", name: "Tester" }));
    const created = await post({}, "/api/rooms/create");
    assert.equal(created.status, 201);
    assert.equal(created.headers.get("access-control-allow-origin"), process.env.CLIENT_URL);
    const { roomId } = await created.json();
    assert.equal((await post({ roomId }, "/api/rooms/join")).status, 200);
    const sockets = [];
    for (let i = 0; i < 2; i++) {
        const socket = io(base, { transports: ["websocket"], extraHeaders: { cookie }, forceNew: true });
        t.after(() => socket.disconnect());
        sockets.push(socket);
        socket.emit("join-room", { roomId });
        await once(socket, "joined-room", { signal: AbortSignal.timeout(4000) });
    }
    for (const event of ["sync-code", "code-change"]) {
        const received = once(sockets[1], "code-change", { signal: AbortSignal.timeout(4000) });
        sockets[0].emit(event, { roomId, socketId: sockets[1].id, code: "abc" });
        assert.equal((await received)[0].code, "abc");
    }
});
