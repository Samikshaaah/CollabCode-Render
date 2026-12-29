const path = require("node:path");
const fs = require("node:fs/promises");
const { embedQuery, model, dimensions, isValidVector } = require("./embeddingService");
const { cosineSimilarity } = require("./cosineSimilarity");

async function readIndex() {
    const file = path.join(__dirname, "embeddings.json");
    const index = JSON.parse(await fs.readFile(file, "utf8"));
    if (index?.model !== model || index.dimensions !== dimensions ||
        !Array.isArray(index.documents) || !index.documents.every(doc =>
            doc?.id && doc.text && doc.metadata?.language && isValidVector(doc.vector))) {
        throw new Error("Incompatible or invalid index. Run buildEmbeddings.js again.");
    }
    return index.documents;
}

// These cutoffs are specific to this index. Recheck with evaluation/calibrate.js.
function relevant(results, k, minScore = 0.65, maxGap = 0.07) {
    if (!results.length) return [];
    const cutoff = Math.max(minScore, results[0].score - maxGap);
    return results.filter(doc => doc.score >= cutoff).slice(0, k);
}

async function retrieve(query, { k = 3, language, minScore, maxGap } = {}) {
    if (!Number.isSafeInteger(k) || k < 1) {
        throw new RangeError("k must be a positive integer.");
    }
    const documents = await readIndex();
    const candidates = documents.filter(doc =>
        !language || doc.metadata.language === "General" || doc.metadata.language === language
    );
    if (candidates.length === 0) return [];

    // Embed once, then compare locally with every eligible document.
    const queryVector = await embedQuery(query);
    const results = candidates.map(doc => ({
        id: doc.id,
        text: doc.text,
        metadata: doc.metadata,
        score: cosineSimilarity(queryVector, doc.vector)
    }));

    results.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    return relevant(results, k, minScore, maxGap);
}

module.exports = { retrieve, relevant };

if (require.main === module) {
    require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
    const [query = "IndexError: list index out of range", count = "3", language] = process.argv.slice(2);
    retrieve(query, { k: Number(count), language }).then(results => {
        for (const result of results) {
            console.log(result.id, result.score.toFixed(6), result.metadata.title);
        }
    }).catch(error => {
        console.error("Retrieval failed:", error.message);
        process.exitCode = 1;
    });
}
