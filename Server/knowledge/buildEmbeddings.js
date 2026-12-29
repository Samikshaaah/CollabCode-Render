const fs = require("node:fs/promises");
const path = require("node:path");
const { loadDocuments } = require("./documentLoader");
const { embedDocument, model, dimensions, isValidVector } = require("./embeddingService");

const indexFile = path.join(__dirname, "embeddings.json");

async function readCache(file) {
    try {
        const saved = JSON.parse(await fs.readFile(file, "utf8"));
        if (saved?.model === model && saved.dimensions === dimensions && Array.isArray(saved.documents)) {
            return new Map(saved.documents.map(doc => [doc?.id, doc]));
        }
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }
    return new Map();
}

async function buildEmbeddings(notes = loadDocuments(), file = indexFile, embed = embedDocument) {
    const cache = await readCache(file);
    const documents = [];
    let generated = 0;

    for (const note of notes) {
        const previous = cache.get(note.id);
        let vector = previous?.vector;
        if (previous?.text !== note.text || !isValidVector(vector)) {
            vector = await embed(note);
            generated++;
        }
        documents.push({ ...note, vector });
    }

    // Publish only a complete index, so a failed API call leaves the last one intact.
    const temporary = file + "." + process.pid + ".tmp";
    try {
        await fs.writeFile(temporary, JSON.stringify({ model, dimensions, documents }) + "\n");
        await fs.rename(temporary, file);
    } finally {
        await fs.rm(temporary, { force: true });
    }
    return { total: documents.length, generated, reused: documents.length - generated };
}

module.exports = { buildEmbeddings };

if (require.main === module) {
    require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
    buildEmbeddings()
        .then(summary => console.log("embeddings.json", summary))
        .catch(error => {
            console.error("Embedding build failed:", error.message);
            process.exitCode = 1;
        });
}
