const authMiddleware = require("../middleware/authMiddleware");
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/user");

const router = express.Router();

const normalizePassword = (password) => {
    if (typeof password !== "string" && typeof password !== "number") {
        return null;
    }

    return String(password);
};


// ========================================
// REGISTER USER
// ========================================

router.post("/register", async (req, res) => {
    try {
        const { name, email, password } = req.body;

        // Validate input
        if (!name || typeof email !== "string" || password === undefined || password === null) {
            return res.status(400).json({
                message: "All fields are required"
            });
        }

        const passwordString = normalizePassword(password);

        if (passwordString === null) {
            return res.status(400).json({
                message: "Password must be a string or number"
            });
        }

        if (passwordString.length < 6) {
            return res.status(400).json({
                message: "Password must be at least 6 characters"
            });
        }

        // Normalize email
        const normalizedEmail = email.trim().toLowerCase();

        // Check existing user
        const existingUser = await User.findOne({
            email: normalizedEmail
        });

        if (existingUser) {
            return res.status(409).json({
                message: "User already exists"
            });
        }

        // Hash password
        const hashedPassword = await bcrypt.hash(passwordString, 10);

        // Create user
        const newUser = await User.create({
            name: name.trim(),
            email: normalizedEmail,
            password: hashedPassword
        });

        return res.status(201).json({
            message: "User registered successfully",
            user: {
                id: newUser._id,
                name: newUser.name,
                email: newUser.email
            }
        });

    } catch (error) {
        console.error("Registration Error:", error);

        if (error.code === 11000) {
            return res.status(409).json({
                message: "Email already registered"
            });
        }

        return res.status(500).json({
            message: "Internal server error"
        });
    }
});


// ========================================
// LOGIN USER
// ========================================

router.post("/login", async (req, res) => {
    try {
        // 1. Get login details
        const { email, password } = req.body;

        // 2. Validate input
        if (
            typeof email !== "string" ||
            password === undefined ||
            password === null
        ) {
            return res.status(400).json({
                message: "Valid email and password are required"
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const passwordString = normalizePassword(password);

        if (passwordString === null) {
            return res.status(400).json({
                message: "Valid email and password are required"
            });
        }

        // 3. Find user
        const user = await User.findOne({
            email: normalizedEmail
        });
        console.log("User found:", !!user);
       
 
        if (!user) {
            return res.status(401).json({
                message: "Invalid email or password"
            });
        }

        // 4. Validate stored hash
        if (typeof user.password !== "string") {
            throw new Error("Stored password hash is not a string");
        }

        // 5. Compare password
        const isPasswordCorrect = await bcrypt.compare(
            passwordString,
            user.password
        );
        

        if (!isPasswordCorrect) {
            return res.status(401).json({
                message: "Invalid email or password"
            });
        }

        // 6. Check JWT secret
        if (!process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET is not configured");
        }

        // 7. Generate JWT
        const token = jwt.sign(
            {
                userId: user._id.toString()
            },
            process.env.JWT_SECRET,
            {
                expiresIn: process.env.JWT_EXPIRES_IN || "1d"
            }
        );

        // 8. Send response
     // 8. Store JWT in an HttpOnly cookie
res.cookie("token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 24 * 60 * 60 * 1000
});

// 9. Send response
return res.status(200).json({
    message: "Login successful",
    user: {
        id: user._id,
        name: user.name,
        email: user.email
    }
});

    } catch (error) {
        console.error("Login Error:", error);

        return res.status(500).json({
            message: "Internal server error"
        });
    }
});
router.get("/me", authMiddleware, async (req, res) => {
    try {
        const user = await User.findById(req.userId).select("-password");

        if (!user) {
            return res.status(404).json({
                message: "User not found"
            });
        }

        return res.status(200).json({
            message: "User authenticated successfully",
            user
        });

    } catch (error) {
        console.error("Get User Error:", error);

        return res.status(500).json({
            message: "Internal server error"
        });
    }
});
// Logout API

router.post("/logout", (req, res) => {
    try {
        res.clearCookie("token", {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/"
        });

        return res.status(200).json({
            success: true,
            message: "Logout successful"
        });

    } catch (error) {
        console.error("Logout Error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
});


module.exports = router;
    