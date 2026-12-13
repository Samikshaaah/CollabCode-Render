import React from "react";
import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

function ProtectRoute() {
    const { user, loading } = useAuth();

    // Wait until authentication check finishes
    if (loading) {
        return (
            <div className="min-vh-100 d-flex justify-content-center align-items-center">
                <h4>Checking authentication...</h4>
            </div>
        );
    }
    // Redirect unauthenticated users
    if (!user) {
        return <Navigate to="/login" replace />;
    }

    return <Outlet />;
}

export default ProtectRoute;