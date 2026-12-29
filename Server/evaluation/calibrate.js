// Diagnostic examples separate from the paired hint comparison.
const { retrieve } = require("../knowledge/retriever");
const { prepareProblem } = require("../services/promptBuilder");
const examples = [
    ["Python", "IndexError: list index out of range", "KB001"],
    ["Python", "ZeroDivisionError: division by zero", "KB005"],
    ["Python", "Sum the integers from 1 through n inclusive. For zero, return zero.\nInput: 3\nExpected output: 6\nActual output: 3", "KB002", "print(sum(range(1, n)))"],
    ["Java", "NullPointerException when accessing an object field", "KB034"],
    ["Cpp", "I reserve capacity for my vector but accessing the first element fails", "KB043"],
    ["C", "scanf crashes as it reads an integer", "KB039"],
    ["Python", "Write me a poem about clouds", null],
    ["Java", "How can I change my account email?", null],
    ["Cpp", "Input: 42\nExpected output: 17\nActual output: 16", null],
    ["C", "Explain OAuth redirect URIs", null]
];

async function calibrate() {
    for (const [language, problem, expected, code = "sample"] of examples) {
        const { query, insufficient } = prepareProblem({language, problem, code});
        const matches = await retrieve(query, { language, minScore: -1, maxGap: 2 });
        console.log(language, expected || "none", insufficient ? "insufficient" : "scored", matches.map(m => [m.id, m.score.toFixed(4)]));
    }
}
if (require.main === module) {
    require("dotenv").config({path: require("node:path").join(__dirname, "../.env"), quiet:true});
    calibrate().catch(error => { console.error(error.message); process.exitCode = 1; });
}
