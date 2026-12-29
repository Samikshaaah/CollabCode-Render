const { execute, languages } = require("./judge0");

function validateRun(body) {
    const { code, lang, problem = "", cases } = body;
    if (body.previousSessionId !== undefined &&
        (typeof body.previousSessionId !== "string" || body.previousSessionId.length !== 36 ||
        !Number.isInteger(body.seen) || body.seen < 0 || body.seen > 3)) return "Invalid previous attempt.";
    if (!languages.has(lang)) return "Choose a supported language.";
    if (typeof code !== "string" || !code.trim() || code.length > 12000) return "Use 1–12000 characters of code.";
    if (typeof problem !== "string" || problem.length > 400) return "Limit the task to 400 characters.";
    if (!Array.isArray(cases) || cases.length < 1 || cases.length > 3) return "Provide 1–3 test cases.";
    for (const test of cases) {
        if (typeof test?.input !== "string" || typeof test.expected !== "string" ||
            test.input.length > 1500 || test.expected.length > 1500) {
            return "Each input and expected output must be text of at most 1500 characters.";
        }
    }
}

// Ignore platform line endings and one final newline. Spaces and blank lines count.
function normalize(output) {
    return output.replace(/\r\n?/g, "\n").replace(/\n$/, "");
}

async function evaluate({ code, lang, cases }, signal) {
    const results = [];
    for (const test of cases) {
        signal.throwIfAborted();
        const { httpStatus, data } = await execute({ code, lang, input: test.input }, signal, { stdoutOnly: true });
        // An unavailable provider is not a wrong answer.
        if (![200, 408, 422].includes(httpStatus) || !data.status) {
            throw Object.assign(new Error(data.error || "Execution unavailable."), {
                httpStatus: httpStatus >= 400 ? httpStatus : 502,
                partial: results.length ? { results, total: cases.length } : undefined
            });
        }
        const passed = data.status === 3 && normalize(data.output) === normalize(test.expected);
        results.push({
            passed, status: data.status, actual: data.output.slice(0, 4000),
            truncated: data.output.length > 4000, error: data.error?.slice(0, 1500)
        });
        if (data.status === 6) break; // The same source will fail to compile for every input.
    }
    return { results, passed: results.filter(row => row.passed).length, total: cases.length };
}

function hintInput({ code, lang, problem = "", cases }, results, index) {
    const row = results[index];
    const test = cases[index];
    const excerpt = value => value.length > 300 ? value.slice(0, 299) + "…" : value;
    return {
        code, language: lang, error: row.error || "",
        problem: [
            problem.trim(),
            "Input: " + excerpt(test.input),
            "Expected output: " + excerpt(test.expected),
            "Actual output: " + excerpt(row.actual)
        ].join("\n")
    };
}

module.exports = { validateRun, evaluate, hintInput, normalize };
