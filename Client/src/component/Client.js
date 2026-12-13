import React from 'react';
import Avatar from "react-avatar";
import { useAuth } from "../context/AuthContext";

function Client({ username }) {
    const { user } = useAuth();

    const isCurrentUser = username === user?.name;

    return (
        <div className='d-flex align-items-center mb-3'>
            <Avatar
                name={username || "User"}
                size={35}
                round="100%"
                className='mr-3'
            />

            {isCurrentUser ? (
                <span className='mx-2 fw-bold'>
                    {username} (You)
                </span>
            ) : (
                <span className='mx-2'>
                    {username}
                </span>
            )}
        </div>
    );
}

export default Client;