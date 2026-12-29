const { randomUUID } = require("node:crypto");
const { generateHint } = require("./hintGenerator");
const { hintInput } = require("./testEvaluator");
const { failureSignature } = require("./failureSignature");

const sessions = new Map();
const lifetime = 15 * 60 * 1000;

function expire() {
    const now = Date.now();
    for (const [id, session] of sessions) {
        if (session.expires <= now) sessions.delete(id);
    }
}
setInterval(expire, 60000).unref();

function startSession(owner, input, signature = null, hints = [], expires = Date.now() + lifetime) {
    expire();
    // Bound memory and avoid one student's runs taking over the cache.
    const owned = [...sessions.keys()].filter(id => sessions.get(id).owner === owner);
    if (owned.length >= 5) sessions.delete(owned[0]);
    if (sessions.size >= 200) sessions.delete(sessions.keys().next().value);
    const id = randomUUID();
    sessions.set(id, { owner, input, expires, hints, signature, busy: false });
    return id;
}

function finishRun(owner, body, results) {
    expire();
    const { previousSessionId, seen = 0 } = body;
    const previous = sessions.get(previousSessionId);
    const owned = previous && previous.owner === owner;
    const index = results.findIndex(row => !row.passed);
    // Retire the old snapshot only after Judge0 returned a complete report.
    if (owned) sessions.delete(previousSessionId);
    if (index < 0) return { sessionId: null, failedCase: null, hints: [], progression: "passed" };

    const signature = failureSignature(body, results[index], index);
    const matches = owned && signature !== null && previous.signature === signature;
    // Copy only hints actually displayed. Never reuse old code or retrieved notes.
    const hints = matches ? previous.hints.slice(0, seen) : [];
    const input = hintInput(body, results, index);
    const sessionId = startSession(owner, input, signature, hints, matches ? previous.expires : undefined);
    const progression = matches ? "continued" : owned ? "changed" : previousSessionId ? "unavailable" : "first";
    return { sessionId, failedCase: index + 1, hints, progression };
}

function reject(httpStatus, message) {
    throw Object.assign(new Error(message), { httpStatus });
}

async function nextHint(owner, id, seen) {
    expire();
    const session = sessions.get(id);
    if (!session || session.owner !== owner) reject(404, "Session unavailable. Run tests again.");
    const { hints } = session;
    if (!Number.isInteger(seen) || seen < 0 || seen > hints.length) reject(400, "Invalid hint position.");
    // Replaying the same click returns its original answer, even after a lost response.
    if (seen < hints.length) return hints[seen];
    if (hints.length === 3) reject(409, "All three hints have been shown.");
    if (session.busy) reject(409, "A hint is already being generated.");

    session.busy = true;
    try {
        const result = await generateHint({ ...session.input, level: hints.length + 1 }, session);
        if (sessions.get(id) !== session || session.expires <= Date.now()) {
            reject(404, "Session unavailable. Run tests again.");
        }
        if (result.hint) hints.push(result);
        return result;
    } finally {
        session.busy = false;
    }
}

module.exports = { startSession, nextHint, finishRun };
