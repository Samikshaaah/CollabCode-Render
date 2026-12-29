const mongoose = require("mongoose");

// MongoDB already makes _id unique. One room can have only one active attempt.
const schema = new mongoose.Schema({
    _id: String, // roomId
    sessionId: String, // changes on every completed test run
    attempt: mongoose.Schema.Types.Mixed,
    documents: mongoose.Schema.Types.Mixed,
    hints: { type: [mongoose.Schema.Types.Mixed], default: [] },
    lockId: String,
    lockUntil: Date,
    expiresAt: { type: Date, required: true, expires: 0 }
}, { versionKey: false });

module.exports = mongoose.model("HintSession", schema);
