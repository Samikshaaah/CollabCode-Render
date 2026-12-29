const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { buildEmbeddings } = require("../knowledge/buildEmbeddings");
const { dimensions } = require("../knowledge/embeddingService");
const { loadDocuments } = require("../knowledge/documentLoader");

async function fixture(t) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "collabcode-test-"));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const file = path.join(dir, "index.json");
    const notes = loadDocuments().slice(0, 2);
    const embed = async () => Array(dimensions).fill(0.25);
    await buildEmbeddings(notes, file, embed);
    return { notes, file, embed };
}

test("reuses unchanged notes, refreshes edits and drops removed notes", async t => {
    const { notes, file, embed } = await fixture(t);
    const cached = await buildEmbeddings(notes, file, () => assert.fail("Unexpected API call"));
    assert.deepEqual(cached, { total: 2, generated: 0, reused: 2 });
    notes[0].text += " New example.";
    assert.equal((await buildEmbeddings(notes, file, embed)).generated, 1);
    await buildEmbeddings(notes.slice(1), file, embed);
    const saved = JSON.parse(await fs.readFile(file, "utf8"));
    assert.deepEqual(saved.documents.map(d => d.id), [notes[1].id]);
});

test("rejects stale models and preserves the old index if generation fails", async t => {
    const { notes, file } = await fixture(t);
    const saved = JSON.parse(await fs.readFile(file, "utf8"));
    saved.model = "other-model";
    await fs.writeFile(file, JSON.stringify(saved));
    await assert.rejects(buildEmbeddings(notes, file, async () => { throw new Error("offline"); }), /offline/);
    assert.deepEqual(JSON.parse(await fs.readFile(file, "utf8")), saved);
});
