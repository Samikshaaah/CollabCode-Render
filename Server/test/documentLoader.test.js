const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadDocuments, prepareDocuments } = require("../knowledge/documentLoader");

const note = {
    id: " KB001 ", title: "Indexing", category: "Arrays", language: "General",
    content: " Indices start at zero. ", commonMistake: "Reading index N.",
    debuggingStrategy: "Check the length."
};

test("loads the real knowledge base from the loader's directory", () => {
    const documents = loadDocuments();
    const indexing = documents.find(doc => doc.id === "KB001");
    assert.equal(indexing.metadata.category, "Arrays");
    assert.match(indexing.text, /zero-based indexing/);
});

test("keeps one chunk per note, trims fields and preserves reference metadata", () => {
    const docs = prepareDocuments([note, { ...note, id: "KB002" }]);
    assert.deepEqual(docs.map(doc => doc.id), ["KB001", "KB002"]);
    assert.equal(docs[0].text, "Indexing\nIndices start at zero.\nCommon mistake: Reading index N.\nDebugging strategy: Check the length.");
    assert.deepEqual(docs[0].metadata, { title: "Indexing", category: "Arrays", language: "General" });
    assert.equal(note.id, " KB001 ");
});

test("rejects empty or incorrectly structured collections", () => {
    for (const input of [null, {}, []]) {
        assert.throws(() => prepareDocuments(input), /non-empty array/);
    }
});

test("reports the position and name of each missing, blank or invalid field", () => {
    for (const field of Object.keys(note)) {
        for (const value of [undefined, "  ", 123]) {
            const invalid = { ...note, id: "KB002", [field]: value };
            assert.throws(() => prepareDocuments([note, invalid]), new RegExp(`Document 2: "${field}"`));
        }
    }
});

test("rejects duplicate IDs even when padded with spaces", () => {
    assert.throws(() => prepareDocuments([note, { ...note, id: "KB001" }]), /duplicate ID "KB001"/);
});
