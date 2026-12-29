const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { randomUUID } = require("node:crypto");
const { normalize } = require("../services/testEvaluator");
const { startSession, nextHint, finishRun } = require("../services/hintSessions");
const { failureSignature } = require("../services/failureSignature");
const note = require("../knowledge/embeddings.json").documents[1];
process.env.JWT_SECRET = randomUUID();
process.env.JUDGE0_BASE_URL = "https://ce.judge0.com";
process.env.GEMINI_API_KEY = "test-only";
const server = require("../index");
const http = global.fetch;
before(() => new Promise(resolve => server.listen(0, "127.0.0.1", resolve)));
after(() => server.close());
async function post(path, body, userId = "alice") {
    const cookie = userId ? "token=" + jwt.sign({ userId }, process.env.JWT_SECRET) : "";
    return http("http://127.0.0.1:" + server.address().port + "/api/" + path, {
        method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
}
const run = {
    code: "n = int(input())\nprint(sum(range(1, n)))", lang: "Python", problem: "Sum 1 through n",
    cases: [{input: "0", expected: "0"}, {input: "3", expected: "6"}]
};
const hint = (sessionId, seen) => ({ sessionId, seen, consent: true });

test("only line endings and one final newline are normalized", () => {
    assert.equal(normalize(" 42 \r\n"), " 42 ");
    assert.equal(normalize("a\r\nb\n\n"), "a\nb\n");
    assert.equal(normalize(""), "");
});

test("provider outages return completed cases without starting a hint session", async t => {
    let submitted = 0;
    t.mock.method(global,"fetch",async (url,opts) => {
        if (opts.method === "POST" && ++submitted > 1) return new Response(null,{status:503});
        return Response.json(opts.method === "POST" ? {token:"ok"} : {status:{id:3},stdout:"MAo="});
    });
    const res = await post("tests/run",run,"partial");
    assert.equal(res.status,502);
    const data = await res.json();
    assert.equal(data.partial.results.length,1);
    assert.equal(data.partial.results[0].passed,true);
    assert.equal(data.sessionId,undefined);
});

test("both routes require auth and invalid runs are rejected before execution", async t => {
    const mock = t.mock.method(global, "fetch", async () => assert.fail());
    assert.equal((await post("tests/run", run, "")).status, 401);
    assert.equal((await post("hints/next", {}, "")).status, 401);
    for (const cases of [[], [...run.cases, ...run.cases], [{input:""}]]) {
        assert.equal((await post("tests/run", { ...run, cases }, "invalid")).status, 400);
    }
    assert.equal(mock.mock.callCount(), 0);
});

test("judge results drive private ordered hints, retries reuse retrieval and cannot skip levels", async t => {
    let embeddings = 0;
    let generations = 0;
    const inputs = [];
    t.mock.method(global, "fetch", async (url, opts) => {
        if (url.startsWith("https://ce.judge0.com/")) {
            if (opts.method === "POST") {
                inputs.push(Buffer.from(JSON.parse(opts.body).stdin, "base64").toString());
                return Response.json({ token: "example" });
            }
            return Response.json({ status: { id: 3 }, stderr: "d2FybmluZw==",
                stdout: Buffer.from(inputs.at(-1) + "\n").toString("base64") });
        }
        if (url.endsWith(":embedContent")) {
            embeddings++;
            return Response.json({ embedding: {values: note.vector} });
        }
        if (++generations === 1) return new Response(null, {status: 429});
        const data = JSON.parse(JSON.parse(opts.body).contents[0].parts[0].text);
        assert.match(data.sample.problem, /Expected output: 6\nActual output: 3/);
        assert.equal(data.previousHints.length, generations - 2);
        const text = JSON.stringify({sourceId: note.id, hint: "What happens at " + generations + "?"});
        return Response.json({candidates:[{finishReason:"STOP", content:{parts:[{text}]}}]});
    });

    const report = await (await post("tests/run", run)).json();
    assert.deepEqual(inputs, ["0", "3"]);
    assert.equal(report.failedCase, 2);
    assert.equal(report.passed, 1);
    assert.equal(generations, 0);
    const id = report.sessionId;
    assert.equal((await post("hints/next", hint(id, 0), "bob")).status, 404);
    assert.equal((await post("hints/next", { ...hint(id,0), consent:false })).status, 400);
    assert.equal((await post("hints/next", hint(id,2))).status, 400);
    assert.equal((await post("hints/next", hint(id,0))).status, 429);
    for (const seen of [0, 0, 1, 2]) {
        const answer = await (await post("hints/next", hint(id,seen))).json();
        assert.equal(answer.level, seen + 1);
    }
    assert.equal((await post("hints/next", hint(id,3))).status, 409);
    assert.equal(embeddings, 1);
    assert.equal(generations, 4);
});

test("passing code has no session, compilation stops early, runtime errors never pass and outages stay errors", async t => {
    let status = 3;
    t.mock.method(global, "fetch", async (url, opts) => {
        if (!status) return new Response(null, {status: 502});
        return Response.json(opts.method === "POST" ? {token:"case"} : {status:{id:status},stdout:"MAo="});
    });
    const body = {...run, cases:run.cases.slice(0,1)};
    const passed = await (await post("tests/run",body,"errors")).json();
    assert.equal(passed.sessionId, null);
    status = 6;
    const failed = await (await post("tests/run",run,"errors")).json();
    assert.equal(failed.results.length, 1);
    assert.match(failed.results[0].error, /Compilation Error/);
    status = 5;
    const timeout = await (await post("tests/run",body,"errors")).json();
    assert.equal(timeout.passed, 0);
    status = 0;
    assert.equal((await post("tests/run",body,"errors")).status, 502);
});

test("expired sessions cannot be used", async t => {
    const id = startSession("expired", {});
    const later = Date.now() + 16 * 60000;
    t.mock.method(Date, "now", () => later);
    await assert.rejects(nextHint("expired",id,0), {httpStatus:404});
    const fresh = finishRun("expired", {...run, previousSessionId:id, seen:1}, [{status:3, actual:"1"}]);
    assert.equal(fresh.progression, "unavailable");
    assert.deepEqual(fresh.hints, []);
});

test("match diagnostics across shifted lines but distinguish changed failures and test cases", () => {
    function key(error, status = 11, body = run, actual = "", index = 0) {
        return failureSignature(body, {error, status, actual}, index);
    }
    assert.equal(key("File main.py, line 2\nIndexError: list index out of range"),
        key("File main.py, line 4\nIndexError: list index out of range"));
    assert.equal(key("main.cpp:2:4: error: missing ;", 6), key("main.cpp:5:2: error: missing ;", 6));
    assert.equal(key("java.lang.ArithmeticException: / by zero\n at Main.main(Main.java:2)"),
        key("java.lang.ArithmeticException: / by zero\n at Main.main(Main.java:9)"));
    assert.notEqual(key("IndexError: bad index"), key("ZeroDivisionError: division by zero"));
    assert.notEqual(key("NameError: a"), key("NameError: b"));
    assert.notEqual(key("", 3, run, "3"), key("", 3, run, "3 "));
    assert.notEqual(key("", 3), key("", 5));
    assert.notEqual(key("", 3), key("", 3, run, "", 1));
    for (const patch of [{lang:"C"}, {problem:"Other"}, {cases:[{input:"2",expected:"0"}]},
        {cases:[{input:"0",expected:"2"}]}]) {
        assert.notEqual(key("", 3), key("", 3, {...run, ...patch}));
    }
    assert.equal(failureSignature(run, {truncated:true}, 0), null);
});

test("reruns keep seen hints privately, refresh the sample, reset for a new error and end on success", async t => {
    const user = "reruns";
    let status = 3;
    let embeddings = 0;
    const samples = [];
    t.mock.method(global, "fetch", async (url, opts) => {
        if (url.startsWith("https://ce.judge0.com/")) {
            if (!status) return new Response(null, {status:502});
            if (opts.method === "POST") return Response.json({token:"demo"});
            return Response.json({status:{id:status}, stdout:status === 3 ? "Mwo=" : "",
                stderr:status === 3 ? "" : Buffer.from("IndexError: list index out of range").toString("base64")});
        }
        if (url.endsWith(":embedContent")) {
            embeddings++;
            return Response.json({embedding:{values:note.vector}});
        }
        samples.push(JSON.parse(JSON.parse(opts.body).contents[0].parts[0].text));
        const text = JSON.stringify({sourceId:note.id, hint:"What happens at step " + samples.length + "?"});
        return Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text}]}}]});
    });
    const body = {...run, cases:run.cases.slice(1)};
    const submit = async data => (await post("tests/run", data, user)).json();
    const first = await submit(body);
    const one = await nextHint(user, first.sessionId, 0);
    const edited = {...body, code:"\n" + body.code, previousSessionId:first.sessionId, seen:1};
    const stranger = finishRun("another", edited, [{status:3,actual:"3\n"}]);
    assert.equal(stranger.progression, "unavailable");
    assert.deepEqual(stranger.hints, []);
    status = 0;
    assert.equal((await post("tests/run", edited, user)).status, 502);
    status = 3;
    const second = await submit(edited);
    assert.equal(second.progression, "continued");
    assert.deepEqual(second.hints, [one]);
    await assert.rejects(nextHint(user, first.sessionId, 0), {httpStatus:404});
    assert.equal((await nextHint(user, second.sessionId, 1)).level, 2);
    assert.equal(embeddings, 2);
    assert.equal(samples[1].sample.code, edited.code);
    assert.deepEqual(samples[1].previousHints, [one.hint]);
    const retry = await submit({...edited, previousSessionId:second.sessionId, seen:1});
    assert.deepEqual(retry.hints, [one]);
    status = 11;
    const changed = await submit({...edited, previousSessionId:retry.sessionId, code:"print([][1])"});
    assert.equal(changed.progression, "changed");
    assert.deepEqual(changed.hints, []);
    assert.equal((await nextHint(user, changed.sessionId, 0)).level, 1);
    assert.deepEqual(samples[2].previousHints, []);
    status = 3;
    const passed = await submit({...edited, previousSessionId:changed.sessionId, cases:[{input:"3",expected:"3"}]});
    assert.equal(passed.sessionId, null);
    await assert.rejects(nextHint(user, changed.sessionId, 0), {httpStatus:404});
});
