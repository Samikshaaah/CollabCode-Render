// Compare two non-zero embeddings from the same model.
function cosineSimilarity(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) {
        throw new TypeError("Expected two arrays of numbers.");
    }
    if (a.length === 0 || a.length !== b.length) {
        throw new RangeError("Vectors must have the same non-zero length.");
    }

    let dotProduct = 0;
    let squaredLengthA = 0;
    let squaredLengthB = 0;

    for (let i = 0; i < a.length; i++) {
        if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) {
            throw new TypeError("Every coordinate must be a finite number.");
        }
        dotProduct += a[i] * b[i];
        squaredLengthA += a[i] * a[i];
        squaredLengthB += b[i] * b[i];
    }

    const lengthA = Math.sqrt(squaredLengthA);
    const lengthB = Math.sqrt(squaredLengthB);
    if (lengthA === 0 || lengthB === 0) {
        throw new RangeError("A zero vector has no direction.");
    }

    const score = dotProduct / (lengthA * lengthB);
    // Floating-point rounding can put the result just outside [-1, 1].
    return Math.max(-1, Math.min(1, score));
}

module.exports = { cosineSimilarity };

// Local demo only. Importing this module does not load the index.
if (require.main === module) {
    console.log("[3, 4] vs [4, 3]:", cosineSimilarity([3, 4], [4, 3]));
    const { documents } = require("./embeddings.json");
    const first = documents[0];
    console.log("Comparing each note with", first.id, first.metadata.title);
    for (const doc of documents) {
        const score = cosineSimilarity(first.vector, doc.vector);
        console.log(doc.id, score.toFixed(6), doc.metadata.title);
    }
}
