const router = require("express").Router();
const { setTimeout: delay } = require("node:timers/promises");
const authMiddleware = require("../middleware/authMiddleware");

// https://ce.judge0.com/languages
const languages = new Map([["C", 50], ["Cpp", 54], ["Java", 62], ["Python", 71]]);
const encode = text => Buffer.from(text).toString("base64");
const decode = text => text ? Buffer.from(text, "base64").toString("utf8") : "";

function formatResult(result) {
    const { id, description } = result.status;
    const output = decode(result.stdout);
    const stderr = decode(result.stderr);
    const details = [decode(result.compile_output), stderr, decode(result.message)].filter(Boolean).join("\n");
    if (id === 3) return { status: id, output: output + stderr };

    let reason = description || "Execution failed";
    if (id === 4) reason = "Wrong Answer";
    if (id === 5) reason = "Time Limit Exceeded";
    if (id === 6) reason = "Compilation Error";
    if (/memory limit exceeded|out of memory|memoryerror|cannot allocate memory|bad_alloc|heap space/i.test(reason + "\n" + details)) {
        reason = "Memory Limit Exceeded";
    }
    return { status: id, output, error: [reason, details].filter(Boolean).join("\n") };
}

router.post("/", authMiddleware, async (req, res) => {
    const { code, input = "", lang } = req.body || {};
    const fail = (status, error) => res.status(status).json({ error });
    if (typeof code !== "string" || !code.trim()) return fail(400, "Code cannot be empty.");
    if (typeof input !== "string") return fail(400, "Input must be a string.");
    if (!languages.has(lang)) return fail(400, "Unsupported language.");

    const base = process.env.JUDGE0_BASE_URL?.trim().replace(/\/+$/, "");
    const key = process.env.JUDGE0_API_KEY?.trim();
    const url = URL.parse(base);
    const demo = base === "https://ce.judge0.com" && process.env.NODE_ENV !== "production";
    if (!url || url.protocol !== "https:" || (!demo && !key)) {
        return fail(503, "Judge0 is not configured.");
    }
    const headers = { "Content-Type": "application/json" };
    if (url.hostname.endsWith(".rapidapi.com")) {
        headers["X-RapidAPI-Key"] = key;
        headers["X-RapidAPI-Host"] = url.hostname;
    } else if (key && !demo) {
        headers["X-Auth-Token"] = key;
    }

    const disconnect = new AbortController();
    const signal = AbortSignal.any([disconnect.signal, AbortSignal.timeout(30000)]);
    const cancel = () => disconnect.abort();
    res.once("close", cancel);

    async function request(path, body) {
        const response = await fetch(base + "/submissions" + path, {
            method: body ? "POST" : "GET",
            headers,
            body: JSON.stringify(body),
            redirect: "error",
            signal: AbortSignal.any([signal, AbortSignal.timeout(body ? 22000 : 8000)])
        });
        if (!response.ok) {
            await response.body?.cancel();
            throw Object.assign(new Error("Judge0 request failed"), { status: response.status });
        }
        return response.json();
    }

    try {
        const { token } = await request("?base64_encoded=true&wait=false", {
            language_id: languages.get(lang),
            source_code: encode(code),
            stdin: encode(input),
            cpu_time_limit: 2,
            wall_time_limit: 5
        });
        if (typeof token !== "string" || !/^[\w-]+$/.test(token)) {
            return fail(502, "Judge0 returned an invalid token.");
        }
        let retries = 2;
        for (let poll = 0; poll < 20; poll++) {
            await delay(Math.min(500 * (poll + 1), 1500), undefined, { signal });
            // A failed read can be retried without submitting the program twice.
            let result;
            try {
                result = await request("/" + token + "?base64_encoded=true&fields=status,stdout,stderr,compile_output,message");
            } catch (error) {
                const transient = error.name === "TimeoutError" || error.cause?.code || error.status >= 500;
                if (!transient || signal.aborted || retries === 0) throw error;
                retries--;
                continue;
            }
            const id = result.status?.id;
            if (!Number.isInteger(id) || id < 1) return fail(502, "Invalid Judge0 result.");
            if (id === 1 || id === 2) continue;
            const status = id === 3 ? 200 : id === 13 ? 502 : id === 5 ? 408 : 422;
            return res.status(status).json(formatResult(result));
        }
        return fail(504, "Timed out waiting for Judge0.");
    } catch (error) {
        if (res.destroyed || disconnect.signal.aborted) return;
        if (signal.aborted || error.name === "TimeoutError") return fail(504, "Judge0 request timed out.");
        if (error.status === 429) return fail(429, "Judge0 request limit reached. Try again later.");
        if ([401, 403].includes(error.status)) return fail(502, "Judge0 denied access. Check server credentials.");
        if (error.status === 422) return fail(422, "Judge0 rejected the submission.");
        return fail(502, "Judge0 is unavailable or returned an invalid response.");
    } finally {
        res.off("close", cancel);
    }
});

module.exports = router;
