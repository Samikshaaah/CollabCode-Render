import React from 'react';
import './App.css';
import Login from './component/Login';
import ProtectRoute from "./routes/ProtectRoute";

import Home from './component/Home';
import Editorpage from './component/Editorpage';
import Register from './component/Register';

import { Routes, Route } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';

import { AuthProvider } from './context/AuthContext';

function App() {
    return (
        <AuthProvider>
            <Toaster position="top-center" />

         <Routes>
    {/* Public routes */}
    <Route path="/login" element={<Login />} />
    <Route path="/register" element={<Register />} />

    {/* Protected routes */}
    <Route element={<ProtectRoute />}>
        <Route path="/" element={<Home />} />
        <Route path="/editor/:roomId" element={<Editorpage />} />
    </Route>
</Routes>
        </AuthProvider>
    );
}

export default App;