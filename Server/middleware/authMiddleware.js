const jwt = require("jsonwebtoken");

const authMiddleware = (req, res, next) => {
    try {
        // Get JWT from HttpOnly cookie
        const token = req.cookies.token;

        // Check whether token exists
        if (!token) {
            return res.status(401).json({
                message: "Access denied. Please login first."
            });
        }

        // Verify JWT
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        // Extract user ID
        req.userId = decoded.userId;

        // Allow request to continue
        next();

    } catch (error) {
        return res.status(401).json({
            message: "Invalid or expired token"
        });
    }
};

module.exports = authMiddleware;