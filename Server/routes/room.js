const express = require("express");
const router = express.Router();

const Room = require("../models/Room");
const authMiddleware = require("../middleware/authMiddleware");
const { randomUUID } = require("crypto");

// ==================================
// CREATE ROOM API
// ==================================

router.post("/create", authMiddleware, async (req, res) => {
    try {
        // Generate a unique Room ID
        const roomId = randomUUID();

        // Save room details in MongoDB
        const room = await Room.create({
            roomId: roomId,
            createdBy: req.userId,
            participants: [req.userId]
        });

        res.status(201).json({
            message: "Room created successfully",
            roomId: room.roomId
        });

    } catch (error) {
        console.error("Create Room Error:", error);

        res.status(500).json({
            message: "Failed to create room"
        });
    }
});


// ==================================
// JOIN ROOM API
// ==================================

router.post("/join", authMiddleware, async (req, res) => {
    try {
        const { roomId } = req.body;

        // Check Room ID
        if (typeof roomId !== "string" || !roomId.trim()) {
            return res.status(400).json({
                message: "Please provide Room ID"
            });
        }

        // Find room in MongoDB
        const room = await Room.findOne({
            roomId: roomId,
            isActive: true
        });

        if (!room) {
            return res.status(404).json({
                message: "Room not found or inactive"
            });
        }

        // Add user to participants without duplicates
        await Room.updateOne(
            { _id: room._id },
            {
                $addToSet: {
                    participants: req.userId
                }
            }
        );

        res.status(200).json({
            message: "Joined room successfully",
            roomId: room.roomId
        });

    } catch (error) {
        console.error("Join Room Error:", error);

        res.status(500).json({
            message: "Failed to join room"
        });
    }
});

module.exports = router;
