const router = require("express").Router();
const authMiddleware = require("../middleware/authMiddleware");
const { execute } = require("../services/judge0");

router.post("/", authMiddleware, async (req, res, next) => {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.once("close", cancel);
    try {
        const result = await execute(req.body || {}, controller.signal);
        if (!res.destroyed) res.status(result.httpStatus).json(result.data);
    } catch (error) {
        if (!controller.signal.aborted) next(error);
    } finally {
        res.off("close", cancel);
    }
});

module.exports = router;
