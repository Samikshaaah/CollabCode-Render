const { test } = require("node:test");
const assert = require("node:assert/strict");
const { cosineSimilarity } = require("../knowledge/cosineSimilarity");

test("matches the hand calculation and gives the same score in either order", () => {
    assert.equal(cosineSimilarity([3, 4], [4, 3]), 24 / 25);
    assert.equal(cosineSimilarity([4, 3], [3, 4]), 24 / 25);
});

test("compares direction independently of vector length", () => {
    assert.equal(cosineSimilarity([3, 4], [6, 8]), 1);
    assert.equal(cosineSimilarity([3, 4], [-4, 3]), 0);
    assert.equal(cosineSimilarity([3, 4], [-3, -4]), -1);
});

test("rejects malformed or directionless vectors", () => {
    for (const bad of [null, [NaN, 1], [1, Infinity], ["1", 2]]) {
        assert.throws(() => cosineSimilarity([1, 2], bad), TypeError);
    }
    assert.throws(() => cosineSimilarity([], []), RangeError);
    assert.throws(() => cosineSimilarity([1], [1, 2]), RangeError);
    assert.throws(() => cosineSimilarity([0, 0], [1, 2]), RangeError);
});

test("every saved embedding has self-similarity close to one", () => {
    const { documents } = require("../knowledge/embeddings.json");
    assert.ok(documents.length > 0);
    for (const { vector } of documents) {
        assert.ok(Math.abs(cosineSimilarity(vector, vector) - 1) < 1e-12);
    }
});
