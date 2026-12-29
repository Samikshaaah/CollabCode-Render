const express = require('express');
const app = express();
const jwt = require("jsonwebtoken");
const cookie = require("cookie");
const User = require("./models/user");
const Room = require("./models/Room");
const authRoutes = require("./routes/auth");
const dns = require("dns");
const roomRoutes = require("./routes/room");
require("dotenv").config();
if (!process.env.RENDER) dns.setServers(["8.8.8.8", "8.8.4.4"]);
const clientOrigin = process.env.CLIENT_URL || process.env.RENDER_EXTERNAL_URL;

const connectDB = require("./config/db");
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const path = require("path");
const compile = require("./routes/compile");
const bodyParser = require("body-parser");

app.use(cors({
    origin: clientOrigin,
    credentials: true
}));

app.use(bodyParser.json());
app.use("/compile", (err, req, res, next) => {
    if (err.type === "entity.too.large") return res.status(413).json({ error: "Request exceeds 100 KB." });
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON." });
    next(err);
});
app.use(cookieParser());

app.use("/api/auth", authRoutes); 
app.use("/api/rooms", roomRoutes);
app.use("/compile", compile);
app.use("/api", require("./routes/debugging"));

const frontendPath = path.join(__dirname, "../Client/build");
app.use(express.static(frontendPath));
app.get(["/", "/login", "/register", "/editor/:roomId"], (req, res) => {
    res.sendFile(path.join(frontendPath, "index.html"));
});

// Socket.IO server
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: clientOrigin,
        credentials: true
    }
});
// Only announce changes. Clients must recheck room membership to read the snapshot.
app.set("notifyHints", roomId => io.to(roomId).emit("room-hints-changed", { roomId }));
// SOCKET.IO JWT AUTHENTICATION
io.use(async (socket, next) => {
    try {
        const cookieHeader = socket.handshake.headers.cookie;

        if (!cookieHeader) {
            return next(new Error("Authentication required. Please login."));
        }

        const cookies = cookie.parse(cookieHeader);
        const token = cookies.token;

        if (!token) {
            return next(new Error("Authentication token not found."));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const user = await User.findById(decoded.userId);

        if (!user) {
            return next(new Error("User not found."));
        }

        socket.userId = user._id.toString();
        socket.username = user.name;

        next();

    } catch (error) {
        console.error("Socket Authentication Error:", error.message);
        next(new Error("Invalid or expired authentication token."));
    }
});

// const Port = process.env.Port || 5000;

const userSocketMap = {};

const getAllConnectedClients = (roomId) => {
  return Array.from(io.sockets.adapter.rooms.get(roomId) || []).map((socketId) => {
    return {
      socketId,
      username: userSocketMap[socketId],
    }
  });
}
io.on("connection", (socket) => {

    socket.on("join-room", async ({ roomId }) => {
        try {
            if (typeof roomId !== "string") return socket.emit("room-error", { message: "Invalid room." });
            // Check whether the room exists and the user is a participant
            const room = await Room.findOne({
                roomId: roomId,
                isActive: true,
                participants: socket.userId
            });

            if (!room) {
                return socket.emit("room-error", {
                    message: "You are not authorized to join this room."
                });
            }

            // Use authenticated username from backend
            const username = socket.username;

            userSocketMap[socket.id] = username;

            await socket.join(roomId);

            const clients = getAllConnectedClients(roomId);

            // Notify all users that someone has joined
            clients.forEach(({ socketId }) => {
                io.to(socketId).emit("joined-room", {
                    clients,
                    username,
                    socketId: socket.id,
                });
            });

        } catch (error) {
            console.error("Join Room Socket Error:", error);

            socket.emit("room-error", {
                message: "Unable to join room."
            });
        }
    });

    socket.on("code-change", ({ roomId, code }) => {

        // Only allow code changes in rooms the socket has joined
        if (!socket.rooms.has(roomId)) return;

        socket.in(roomId).emit("code-change", { code });
    });

    socket.on("sync-code", ({ socketId, code }) => {

    const targetSocket = io.sockets.sockets.get(socketId);

    // Check whether the target socket exists
    if (!targetSocket) return;

    // Check whether both users share a room
    const sharedRoom = [...socket.rooms].some(roomId =>
        roomId !== socket.id && targetSocket.rooms.has(roomId)
    );

    if (!sharedRoom) return;

    targetSocket.emit("code-change", { code });
});

    socket.on("disconnecting", () => {
        const rooms = [...socket.rooms];

        rooms.forEach((roomId) => {
            socket.in(roomId).emit("disconnected", {
                socketId: socket.id,
                username: userSocketMap[socket.id],
            });
        });

        delete userSocketMap[socket.id];
        socket.leave();
    });

});


const startServer = async () => {

    await connectDB();

    server.listen(process.env.PORT || 5000, () => {
        console.log(`Server running on port ${process.env.PORT || 5000}`);
    });

};

if (require.main === module) startServer();
module.exports = server;
