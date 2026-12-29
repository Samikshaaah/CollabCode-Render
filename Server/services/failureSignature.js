const { normalize } = require("./testEvaluator");

// Ignore source locations that shift when a student inserts blank lines.
// Keep exception names, messages, variable names and values.
function diagnostic(error) {
    const lines = error.split(/\r?\n/).map(line => line.trim());
    const exception = lines.findLast(line =>
        /^(?:Exception in thread "[^"]+" )?(?:[\w$]+\.)*[\w$]*(?:Error|Exception)(?::|$)/.test(line)
    );
    if (exception) return exception;
    const compiler = lines.find(line => /:\s*(?:fatal )?error:/.test(line));
    if (compiler) return compiler.replace(/^.*?:\d+(?::\d+)?:\s*/, "");
    return lines.map(line => line.replace(/, line \d+\b/g, ", line #")
        .replace(/\.(java|cpp|c):\d+(?::\d+)?/g, ".$1:#")).join("\n");
}

function failureSignature({ lang, problem = "", cases }, row, index) {
    // A shared output prefix alone is insufficient evidence.
    if (row.truncated || row.error?.length >= 1500) return null;
    const test = cases[index];
    return JSON.stringify([
        lang, problem.trim(), index, test.input, normalize(test.expected),
        row.status, normalize(row.actual), diagnostic(row.error || "")
    ]);
}

module.exports = { failureSignature };
