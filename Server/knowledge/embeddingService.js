const path = require("node:path");
const { loadDocuments } = require("./documentLoader");
const { geminiRequest } = require("../services/geminiRequest");

const model = "gemini-embedding-2";
const dimensions = 768;
const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent`;

async function embedDocument(doc, apiKey) {
    // The loader puts the title on the first line. Send it only once.
    const [title, ...lines] = doc.text.split("\n");
    return requestEmbedding(`title: ${title} | text: ${lines.join("\n")}`, apiKey);
}

async function embedQuery(query, apiKey) {
    if (typeof query !== "string" || !query.trim()) {
        throw new TypeError("Enter a debugging question or error message.");
    }
    return requestEmbedding(`task: search result | query: ${query.trim()}`, apiKey);
}

// Documents and searches use different text formats but the same model and dimensions.
async function requestEmbedding(text, apiKey = process.env.GEMINI_API_KEY) {
    if (!apiKey?.trim()) {
        throw Object.assign(new Error("Set GEMINI_API_KEY in Server/.env before generating embeddings."),
            { httpStatus: 503, publicMessage: "AI hints are not configured." });
    }

    const response = await geminiRequest(endpoint, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey.trim()
        },
        body: JSON.stringify({
            model: `models/${model}`,
            content: { parts: [{ text }] },
            outputDimensionality: dimensions
        }),
        signal: AbortSignal.timeout(15000),
        redirect: "error"
    }, "embedding");
    const data = await response.json();
    const vector = data?.embedding?.values;
    if (!isValidVector(vector)) {
        throw new Error("Gemini returned an invalid embedding.");
    }
    return vector;
}

function isValidVector(vector) {
    return Array.isArray(vector) && vector.length === dimensions &&
        vector.every(Number.isFinite) && vector.some(value => value !== 0);
}

module.exports = { embedDocument, embedQuery, model, dimensions, isValidVector };

async function preview() {
    require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
    const doc = loadDocuments()[0];
    const vector = await embedDocument(doc);
    console.log(doc.id, doc.metadata.title);
    console.log("Model:", model);
    console.log("Dimensions:", vector.length);
    console.log("First five values:", vector.slice(0, 5));
}

if (require.main === module) {
    preview().catch(error => {
        console.error("Embedding preview failed:", error.message);
        process.exitCode = 1;
    });
}
