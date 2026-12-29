const { retrieve } = require("../knowledge/retriever");
const { prepareProblem, buildPrompt } = require("./promptBuilder");
const { geminiRequest } = require("./geminiRequest");

const model = "gemini-3.1-flash-lite";
const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

async function requestHint(prompt) {
    const response = await geminiRequest(endpoint, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": process.env.GEMINI_API_KEY?.trim()
        },
        body: JSON.stringify({
            systemInstruction: { parts: [{ text: prompt.instructions }] },
            contents: [{ role: "user", parts: [{ text: prompt.context }] }],
            generationConfig: {
                responseMimeType: "application/json",
                responseJsonSchema: {
                    type: "object",
                    properties: { hint: { type: "string" }, sourceId: { type: "string" } },
                    required: ["hint", "sourceId"]
                },
                maxOutputTokens: 1024
            }
        }),
        signal: AbortSignal.timeout(20000),
        redirect: "error"
    }, "hint");
    const data = await response.json();
    const candidate = data.candidates?.[0];
    if (candidate?.finishReason !== "STOP") throw new Error("Gemini did not complete the hint.");
    const text = candidate.content?.parts?.filter(part => !part.thought).map(part => part.text).join("");
    try {
        return JSON.parse(text);
    } catch {
        throw new Error("Gemini returned an unreadable hint.");
    }
}

// Reject obvious solutions before displaying or storing the model response.
function leaksSolution(hint) {
    if (/\b(?:largest|last|highest|correct) (?:valid )?index (?:is|would be|should be) (?:\d+|zero|one|two|three|four|five|six|seven|eight|nine)\b/i.test(hint)) return true;
    return /[`{}]|\b(?:return|print|printf|range)\s*\((?!\))|(?:\w+\s*(?:==|!=|<=|>=|\+=|-=|=|\+\+|--)|\b\w+\s*[+\-*/]\s*\d+\b)/i.test(hint) ||
        /\b(?:replace|change|switch|set)\b.{0,50}\b(?:with|instead|to (?:\d+|[a-z]\b|the value|true|false))\b|\b(?:solution|correct answer|fixed code|final answer)\s*(?:is|:)|\b(?:one (?:higher|lower|more|less) than|add one to|subtract one from|you (?:need to|should|must) (?:use|add|remove|include|replace|change))\b/i.test(hint);
}

function plainHint(raw, sample, level) {
    let text = raw.trim().replace(/`(\w+(?:\(\))?)`/g, "$1");
    if (level === 1) text = text.split(/(?<=[.!?])\s+/).at(-1).trim();
    // A verbatim reference to the student's range is evidence, not a proposed edit.
    // Keep novel expressions intact for the leakage filter to reject.
    if (sample.language === "Python") {
        const compact = sample.code.replace(/\s/g, "");
        text = text.replace(/`?\brange\([\w, +\-]+\)`?/g, value =>
            compact.includes(value.replace(/[`\s]/g, "")) ? "the current range" : value);
    }
    return text;
}

async function generateHint(input, session = {}) {
    const problem = prepareProblem(input);
    const { query, sample, level } = problem;
    if (problem.insufficient) return { level, hint: null, source: null };
    // A session always belongs to one immutable run, so the query stays the same.
    session.documents ??= await retrieve(query, { language: sample.language, k: 3 });
    const documents = session.documents;
    if (!documents.length) return { level, hint: null, source: null };

    const prompt = buildPrompt(problem, documents, session.hints);
    const answer = await requestHint(prompt);
    if (answer?.sourceId === "" && answer.hint === "") {
        return { level, hint: null, source: null };
    }

    // Resolve the title from our own index, and reject invented IDs.
    const source = documents.find(doc => doc.id === answer?.sourceId);
    const raw = typeof answer?.hint === "string" ? answer.hint.trim() : "";
    if (!source || !raw || raw.includes("```") || raw.length > 600) {
        throw new Error("Invalid hint or unknown reference.");
    }
    const hint = plainHint(raw, sample, level);
    if (hint.split(/\s+/).length > 50) throw new Error("Invalid hint or unknown reference.");
    if ((level === 1 && !/^[^?]+\?$/.test(hint)) || leaksSolution(hint)) {
        throw Object.assign(new Error("Hint withheld because it may give away the solution. Retry for a different hint."), { httpStatus: 422 });
    }
    return { level, hint, source: { id: source.id, title: source.metadata.title } };
}

module.exports = { generateHint, requestHint, leaksSolution, model };

// Only this built-in example is sent when running the file from a terminal.
if (require.main === module) {
    const path = require("node:path");
    require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
    generateHint({
        language: "Python",
        code: "arr = [10, 20, 30]\nprint(arr[3])",
        error: "IndexError: list index out of range",
        level: Number(process.argv[2] ?? 1)
    }).then(result => console.log(result)).catch(error => {
        console.error("Hint demo failed:", error.message);
        process.exitCode = 1;
    });
}
