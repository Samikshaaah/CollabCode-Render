const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadDocuments } = require("../knowledge/documentLoader");
const { embedDocument, dimensions } = require("../knowledge/embeddingService");

const doc = loadDocuments()[0];

test("a temporary 503 is retried once within the original deadline", async t => {
    let calls = 0;
    const values = Array(dimensions).fill(1);
    t.mock.method(global, "fetch", async () => ++calls === 1 ?
        new Response(null,{status:503}) : Response.json({embedding:{values}}));
    assert.deepEqual(await embedDocument(doc,"test-only"),values);
    assert.equal(calls,2);
});

test("missing key stops the request locally", async t => {
    const mock = t.mock.method(global, "fetch", async () => assert.fail("Unexpected request"));
    await assert.rejects(embedDocument(doc, " "), /GEMINI_API_KEY/);
    assert.equal(mock.mock.callCount(), 0);
});

test("embeds one loaded document and extracts its vector", async t => {
    const values = Array(dimensions).fill(0.25);
    t.mock.method(global, "fetch", async (url, options) => {
        assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent");
        assert.equal(options.headers["x-goog-api-key"], "test-only");
        const body = JSON.parse(options.body);
        assert.equal(body.outputDimensionality, 768);
        assert.equal(body.content.parts.length, 1);
        const text = body.content.parts[0].text;
        assert.equal(text, "title: " + doc.text.replace("\n", " | text: "));
        return Response.json({ embedding: { values } });
    });
    assert.deepEqual(await embedDocument(doc, "test-only"), values);
});

test("reports quota errors without exposing provider response text", async t => {
    t.mock.method(global, "fetch", async () => new Response("private details", { status: 429 }));
    await assert.rejects(embedDocument(doc, "test-only"), {
        message: "Gemini embedding request failed (HTTP 429)."
    });
});

test("rejects missing, short, zero and non-numeric embeddings", async t => {
    let values;
    t.mock.method(global, "fetch", async () => Response.json({ embedding: { values } }));
    for (values of [undefined, [1], Array(dimensions).fill(0), Array(dimensions).fill("1")]) {
        await assert.rejects(embedDocument(doc, "test-only"), /invalid embedding/);
    }
});
