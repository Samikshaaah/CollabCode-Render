const { randomUUID } = require("node:crypto");
const Session = require("../models/HintSession");
const { evaluate, hintInput } = require("./testEvaluator");
const { failureSignature } = require("./failureSignature");
const { generateHint } = require("./hintGenerator");

const hour = 3600000;
const expiry = () => new Date(Date.now() + hour);
const available = () => ({ $or: [{ lockUntil: null }, { lockUntil: { $lte: new Date() } }] });
function reject(httpStatus, message) {
    throw Object.assign(new Error(message), { httpStatus });
}
function conflict() {
    reject(409, "The room is busy or the attempt changed. Check the latest room results and retry.");
}

// Never send lock details or unrelated request fields to room members.
function view(doc) {
    if (!doc?.attempt || doc.expiresAt <= new Date()) return null;
    return { ...doc.attempt, sessionId: doc.sessionId, hints: doc.hints, expiresAt: doc.expiresAt };
}
async function current(roomId) {
    return view(await Session.findById(roomId).lean());
}

// A lease recovers automatically if the server stops during an external request.
// Every write checks its unique lock ID so a late response cannot win.
async function withLease(roomId, filter, create, seconds, work) {
    const lockId = randomUUID();
    const lockUntil = new Date(Date.now() + seconds * 1000);
    const update = { $set: { lockId, lockUntil } };
    if (create) {
        update.$set.expiresAt = lockUntil;
        update.$unset = { attempt: 1, sessionId: 1, documents: 1 };
        update.$set.hints = [];
    }
    let doc;
    try {
        doc = await Session.findOneAndUpdate(
            { _id: roomId, ...filter }, update, { returnDocument: "after", upsert: create }
        ).lean();
    } catch (error) {
        if (error.code === 11000) conflict(); // Another request already owns this room.
        throw error;
    }
    if (!doc) conflict();
    const owner = { _id: roomId, lockId };
    try {
        return await work(doc, owner);
    } finally {
        await Session.updateOne(owner, { $unset: { lockId: 1, lockUntil: 1 } });
    }
}

async function runShared(body, signal) {
    const { roomId, previousSessionId, lang, code, problem = "", cases } = body;
    const filter = previousSessionId
        ? { ...available(), sessionId: previousSessionId, expiresAt: { $gt: new Date() } }
        : { $and: [available(), { $or: [{ sessionId: null }, { expiresAt: { $lte: new Date() } }] }] };
    return withLease(roomId, filter, !previousSessionId, 105, async (doc, owner) => {
        const report = await evaluate(body, signal);
        signal.throwIfAborted();
        const index = report.results.findIndex(row => !row.passed);
        if (index < 0) {
            if (!(await Session.deleteOne(owner)).deletedCount) conflict();
            return { ...report, sessionId: null, hints: [], failedCase: null, progression: "passed" };
        }
        const old = view(doc);
        const signature = failureSignature(body, report.results[index], index);
        const same = old && !body.restart && signature !== null &&
            signature === failureSignature(old, old.results[old.failedCase - 1], old.failedCase - 1);
        const attempt = {
            code, lang, problem, cases: cases.map(({ input, expected }) => ({ input, expected })),
            ...report, failedCase: index + 1,
            progression: same ? "continued" : old ? "changed" : "first"
        };
        const saved = await Session.findOneAndUpdate(owner, { $set: {
            attempt, sessionId: randomUUID(), hints: same ? old.hints : [], expiresAt: expiry()
        }, $unset: { documents: 1 } }, { returnDocument: "after" }).lean();
        if (!saved) conflict();
        return view(saved);
    });
}

async function sharedHint({ roomId, sessionId, seen }) {
    if (typeof sessionId !== "string" || !Number.isInteger(seen) || seen < 0 || seen > 2) {
        reject(400, "Invalid hint request.");
    }
    const active = await current(roomId);
    if (!active || active.sessionId !== sessionId) conflict();
    if (seen < active.hints.length) return active.hints[seen];
    const filter = { ...available(), sessionId, expiresAt: { $gt: new Date() }, hints: { $size: seen } };
    return withLease(roomId, filter, false, 50, async (doc, owner) => {
        const attempt = doc.attempt;
        const input = hintInput(attempt, attempt.results, attempt.failedCase - 1);
        const context = { hints: doc.hints, documents: doc.documents };
        const result = await generateHint({ ...input, level: seen + 1 }, context);
        if (!result.hint) return result;
        const saved = await Session.updateOne(
            { ...owner, sessionId, expiresAt: { $gt: new Date() } },
            { $push: { hints: result }, $set: { expiresAt: expiry(), documents: context.documents } }
        );
        if (!saved.matchedCount) conflict();
        return result;
    });
}

module.exports = { current, runShared, sharedHint };
