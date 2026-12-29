const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { randomUUID } = require("node:crypto");

test("live Judge0 tests and Gemini hint progression", { skip: process.env.LIVE_DEBUGGING !== "1" }, async t => {
    process.env.JWT_SECRET = randomUUID();
    const server = require("../index");
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    const cookie = "token=" + jwt.sign({ userId: "demo" }, process.env.JWT_SECRET);
    async function post(path, body) {
        const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/" + path, {
            method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body)
        });
        const data = await response.json();
        assert.equal(response.status, 200, data.error);
        return data;
    }

    const run = await post("tests/run", {
        lang: "Python", code: "n = int(input())\nprint(sum(range(1, n)))",
        problem: "Sum the integers from 1 through n inclusive. For zero, return zero.",
        cases: [{ input: "0", expected: "0" }, { input: "3", expected: "6" }]
    });
    console.log(run.results);
    assert.equal(run.passed, 1);
    assert.equal(run.failedCase, 2);
    for (let seen = 0; seen < 3; seen++) {
        const result = await post("hints/next", { sessionId: run.sessionId, consent: true, seen });
        console.log(result);
        assert.equal(result.level, seen + 1);
        assert.ok(result.hint && result.source);
    }
});
