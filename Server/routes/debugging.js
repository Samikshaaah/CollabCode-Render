const router = require("express").Router();
const auth = require("../middleware/authMiddleware");
const { validateRun, evaluate } = require("../services/testEvaluator");
const { finishRun, nextHint } = require("../services/hintSessions");
const Room = require("../models/Room");
const roomHints = require("../services/roomHints");

// Short, per-user windows for the two new operations on this single-server deployment.
function limit(max, total) {
    const counts = new Map();
    let used = 0;
    setInterval(() => { counts.clear(); used = 0; }, 60000).unref();
    return (req, res, next) => {
        const count = counts.get(req.userId) || 0;
        if (count >= max || used >= total) return res.status(429).json({ error: "Too many requests. Try again in a minute." });
        used++;
        counts.set(req.userId, count + 1);
        next();
    };
}

async function membership(req, res, next) {
    const roomId = req.params.roomId;
    if (roomId === undefined) return next(); // Older clients used private attempts.
    if (!/^[a-f0-9-]{36}$/i.test(roomId)) return res.status(400).json({ error: "Invalid room." });
    try {
        const member = await Room.exists({ roomId, isActive: true, participants: req.userId });
        if (!member) return res.status(403).json({ error: "Join this room to access shared hints." });
        res.set("Cache-Control", "no-store");
        next();
    } catch {
        res.status(503).json({ error: "Unable to verify room membership." });
    }
}

router.get("/debug/:roomId", auth, membership, async (req, res) => {
    try {
        res.json(await roomHints.current(req.params.roomId));
    } catch {
        res.status(503).json({ error: "Room hints unavailable. Retry shortly." });
    }
});

router.post(["/tests/run", "/debug/:roomId/tests/run"], auth, limit(6, 30), membership, async (req, res) => {
    const body = req.body || {};
    const { roomId } = req.params;
    if (roomId && body.share !== true) return res.status(400).json({ error: "Confirm sharing this attempt." });
    const invalid = validateRun(body);
    if (invalid) return res.status(400).json({ error: invalid });
    const controller = new AbortController();
    const stop = () => controller.abort();
    res.once("close", stop);
    try {
        if (roomId) {
            const result = await roomHints.runShared({ ...body, roomId }, controller.signal);
            req.app.get("notifyHints")(roomId);
            return res.json(result);
        }
        const report = await evaluate(body, controller.signal);
        if (controller.signal.aborted) return;
        res.json({ ...report, ...finishRun(req.userId, body, report.results) });
    } catch (error) {
        if (!controller.signal.aborted) {
            res.status(error.httpStatus || 502).json({ error: error.httpStatus ? error.message : "Unable to run tests.", partial: error.partial });
        }
    } finally {
        res.off("close", stop);
    }
});

router.post(["/hints/next", "/debug/:roomId/hints/next"], auth, limit(10, 30), membership, async (req, res) => {
    const { sessionId, seen, consent } = req.body || {};
    if (consent !== true) return res.status(400).json({ error: "Permission to send this example to Gemini is required." });
    try {
        const { roomId } = req.params;
        if (roomId) {
            const result = await roomHints.sharedHint({ roomId, sessionId, seen });
            if (result.hint) req.app.get("notifyHints")(roomId);
            return res.json(result);
        }
        const result = await nextHint(req.userId, sessionId, seen);
        res.json(result);
    } catch (error) {
        res.status(error.httpStatus || 502).json({
            error: error.httpStatus ? error.publicMessage || error.message : "Hint unavailable. Retry without rerunning your tests."
        });
    }
});

module.exports = router;
