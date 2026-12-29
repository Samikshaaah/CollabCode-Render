const { readFileSync } = require("node:fs");
const path = require("node:path");

const knowledgeFile = path.join(__dirname, "debuggingKnowledge.json");
const requiredFields = [
    "id", "title", "category", "language", "content", "commonMistake", "debuggingStrategy"
];

function prepareDocuments(records) {
    if (!Array.isArray(records) || records.length === 0) {
        throw new Error("Expected a non-empty array of debugging documents.");
    }

    const seenIds = new Set();
    return records.map((record, index) => {
        const doc = {};
        for (const field of requiredFields) {
            const value = record?.[field];
            if (typeof value !== "string" || !value.trim()) {
                throw new Error(`Document ${index + 1}: "${field}" must be a non-empty string.`);
            }
            doc[field] = value.trim();
        }

        if (seenIds.has(doc.id)) {
            throw new Error(`Document ${index + 1}: duplicate ID "${doc.id}".`);
        }
        seenIds.add(doc.id);

        // Each note already covers one concept, so it stays together as one chunk.
        const text = [
            doc.title,
            doc.content,
            `Common mistake: ${doc.commonMistake}`,
            `Debugging strategy: ${doc.debuggingStrategy}`
        ].join("\n");

        return {
            id: doc.id,
            text,
            metadata: { title: doc.title, category: doc.category, language: doc.language }
        };
    });
}

// Read once when preparing the index, outside the editor's request handlers.
function loadDocuments(file = knowledgeFile) {
    const raw = readFileSync(file, "utf8");
    return prepareDocuments(JSON.parse(raw));
}

module.exports = { loadDocuments, prepareDocuments };

// Print a preview only when this file is run directly.
if (require.main === module) {
    try {
        const documents = loadDocuments();
        console.log(`Prepared ${documents.length} documents. First document:`);
        console.log(JSON.stringify(documents[0], null, 2));
    } catch (error) {
        console.error("Ingestion failed:", error.message);
        process.exitCode = 1;
    }
}
