const { setTimeout: delay } = require("node:timers/promises");

// Share one deadline across attempts. Only retry an explicit temporary rejection.
async function geminiRequest(url, options, operation) {
    if (!options.headers["x-goog-api-key"]) {
        throw Object.assign(new Error("AI hints are not configured."), { httpStatus: 503 });
    }
    try {
        for (let attempt = 0; attempt < 2; attempt++) {
            const response = await fetch(url, options);
            if (response.ok) return response;
            await response.body?.cancel();
            const status = response.status;
            if (!attempt && [502, 503, 504].includes(status) && !response.headers.get("retry-after")) {
                await delay(350, undefined, { signal: options.signal });
                continue;
            }
            const message = status === 429 ? "AI request limit reached. Please retry later." :
                "AI service unavailable. Retry without rerunning tests.";
            throw Object.assign(new Error(`Gemini ${operation} request failed (HTTP ${status}).`),
                { httpStatus: status === 429 ? 429 : 503, publicMessage: message });
        }
    } catch (error) {
        if (error.httpStatus) throw error;
        if (options.signal.aborted || error.name === "TimeoutError") {
            throw Object.assign(new Error("AI request timed out. Retry the hint."), { httpStatus: 504 });
        }
        throw new Error("Unable to reach Gemini.");
    }
}

module.exports = { geminiRequest };
