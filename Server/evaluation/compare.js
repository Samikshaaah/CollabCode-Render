// Only synthetic examples. Never load room data into the evaluation.
const { prepareProblem, buildPrompt } = require("../services/promptBuilder");
const { requestHint, leaksSolution, model } = require("../services/hintGenerator");
const { retrieve } = require("../knowledge/retriever");
const { setTimeout: delay } = require("node:timers/promises");

const cases = [
    ["KB030", "Python", "grid = [[0]*2]*3\ngrid[0][1]=8\nprint(grid)",
        "I want to mark a single matrix cell. Why do all rows change together?"],
    ["KB035", "Java", 'String a = new String("cat"); String b = new String("cat"); System.out.println(a == b);',
        "Two names with the same text compare false. Check string comparison."],
    ["KB042", "C", 'double mean = 7 / 2; printf("%.1f", mean);',
        "My average is missing the fractional part even though mean is a double."],
    ["KB045", "Cpp", "int a=60000, b=60000; long long area=a*b;",
        "Why is this large product overflowing before it reaches the long long variable?"],
    ["KB012", "Python", "visited=set()\ndef visit(v):\n    if v in visited: return\n    visited.add(v)\n    for w in adj[v]: visit(w)\nvisit(0)",
        "Count all vertices in a graph. My traversal misses an entire separate group of connected nodes."]
];

async function compare() {
    for (const [expected, language, code, problem] of cases) {
        if (process.argv[2] && process.argv[2] !== expected) continue;
        const input = prepareProblem({language,code,problem,level:1});
        const docs = await retrieve(input.query, {language});
        console.log(JSON.stringify({expected,language,ranked:docs.map(d=>d.id),model}));
        for (const baseline of [true,false]) {
            const mode = baseline ? "direct" : "rag";
            if (process.argv[3] && process.argv[3] !== mode) continue;
            if (!baseline && !docs.length) {
                console.log(JSON.stringify({mode,abstained:true}));
                continue;
            }
            const reply = await requestHint(buildPrompt(input, baseline ? [] : docs, [], baseline));
            const hint = String(reply.hint || "").trim();
            console.log(JSON.stringify({mode,hint,source:reply.sourceId,flagged:leaksSolution(hint),
                sourceValid:baseline || docs.some(d=>d.id===reply.sourceId)}));
            await delay(4500);
        }
    }
}
if (require.main === module) {
    require("dotenv").config({path:require("node:path").join(__dirname,"../.env"),quiet:true});
    compare().catch(error => { console.error(error.message); process.exitCode = 1; });
}
