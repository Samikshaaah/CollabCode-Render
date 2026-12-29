const { test } = require("node:test");
const assert = require("node:assert/strict");
const { retrieve, relevant } = require("../knowledge/retriever");
const { documents } = require("../knowledge/embeddings.json");

// A saved vector gives us a known best match without a live API call.
function mockQuery(t, id) {
    const values = documents.find(doc => doc.id === id).vector;
    const original = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "test-only";
    t.after(() => {
        if (original === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = original;
    });
    return t.mock.method(global, "fetch", async () => Response.json({ embedding: { values } }));
}

test("embeds one trimmed query and returns three ranked notes without vectors", async t => {
    const mock = mockQuery(t, "KB003");
    const results = await retrieve("  last candidate skipped  ", {minScore:-1, maxGap:2});
    assert.equal(mock.mock.callCount(), 1);
    const request = JSON.parse(mock.mock.calls[0].arguments[1].body);
    assert.equal(request.content.parts[0].text, "task: search result | query: last candidate skipped");
    assert.equal(results.length, 3);
    assert.equal(results[0].id, "KB003");
    assert.ok(Math.abs(1 - results[0].score) < 1e-12);
    assert.ok(results.every((r, i) => r.text && r.metadata.title && !("vector" in r) &&
        (i === 0 || results[i - 1].score >= r.score)));
});

test("filters language before selecting top K and handles oversized K", async t => {
    mockQuery(t, "KB005");
    const query = "division by zero";
    const python = await retrieve(query, { k: 1, language: "Python" });
    assert.deepEqual(python.map(r => r.id), ["KB005"]);
    const java = await retrieve(query, { k: 1, language: "Java" });
    assert.ok(java.every(doc => ["General", "Java"].includes(doc.metadata.language)));
    const all = await retrieve(query, { k: documents.length + 1, minScore:-1, maxGap:2 });
    assert.equal(all.length, documents.length);
});

test("weak or distant notes are excluded even when there is room in top K", () => {
    const scores = [0.81, 0.79, 0.70, 0.60].map(score => ({score}));
    assert.deepEqual(relevant(scores, 3), scores.slice(0,2));
    assert.deepEqual(relevant(scores.slice(-1), 3), []);
    assert.deepEqual(relevant([], 3), []);
});

test("the shipped index covers the current knowledge base", () => {
    const notes = require("../knowledge/documentLoader").loadDocuments();
    assert.ok(notes.length >= 40);
    assert.deepEqual(documents.map(({vector, ...note}) => note), notes);
});

test("invalid query or K makes no API calls", async t => {
    const mock = t.mock.method(global, "fetch", async () => assert.fail("Unexpected request"));
    for (const k of [0, -1, 1.5, "2"]) {
        await assert.rejects(retrieve("error", { k }), /positive integer/);
    }
    await assert.rejects(retrieve("  "), /debugging question/);
    assert.equal(mock.mock.callCount(), 0);
});
