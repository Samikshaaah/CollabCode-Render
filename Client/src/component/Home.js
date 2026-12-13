import { BACKEND_URL } from "../backend";
import React, { useState } from 'react'
import toast from 'react-hot-toast';

import { useNavigate } from 'react-router-dom';
import { useAuth } from "../context/AuthContext";


function Home() {
  const [roomId, setRoomId] = useState("");
  // const [username, setUserName] = useState("");
  const navigate = useNavigate();
   const { user, logout } = useAuth();

 

const handleLogout = async () => {
    try {
        await logout();
        toast.success("Logged out successfully");
        navigate("/login");
    } catch (error) {
        toast.error(error.message || "Logout failed");
    }
};
 const genrateRoomId = async (e) => {
    e.preventDefault();

    try {
        const response = await fetch(
            BACKEND_URL + "/api/rooms/create",
            {
                method: "POST",
                credentials: "include",
                headers: {
                    "Content-Type": "application/json"
                }
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || "Room creation failed");
        }

        setRoomId(data.roomId);

        toast.success("Room created successfully!");

    } catch (error) {
        console.error("Create room error:", error);
        toast.error(error.message || "Unable to create room");
    }
};
const joinRoom = async () => {
    if (!roomId.trim()) {
        toast.error("Please Enter Room Id");
        return;
    }

    if (!user) {
        toast.error("Please login first");
        navigate("/login");
        return;
    }

    try {
        const response = await fetch(
            BACKEND_URL + "/api/rooms/join",
            {
                method: "POST",
                credentials: "include",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ roomId })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || "Unable to join room");
        }

        navigate(`/editor/${roomId}`, {
            state: { username: user.name }
        });

        toast.success("Joining room");

    } catch (error) {
        console.error("Join room error:", error);
        toast.error(error.message || "Unable to join room");
    }
};
  return (
    <>
      <div className='container-fluid bg-dark w-full min-vh-100'>
        {/* <div className='row justify-content-center w-full align-items-center min-vh-100'>
          <div className='col-12 col-md-6 '>
            <div className='card p-1 mb-6 bg-secondary rounded-lg'>
              <div className='card-body text-center bg-dark px-5 py-4'>
                <img className='img-fluid mx-auto d-block mb-3 rounded' src="/images/logo.png" style={{ maxWidth: '180px' }} />

                <h4 className='text-light text-center mb-3'>Enter The Room Id</h4>

                <div className='form-group mb-3'>
                  <input type='text' className='form-control' placeholder='Room ID' value={roomId} onChange={(e) => setRoomId(e.target.value)} />
                </div>
                <div className='form-group mb-3'>
                  <input type='text' className='form-control' placeholder='UserName' value={username} onChange={(e) => setUserName(e.target.value)} />
                </div>
                <button className='btn btn-success btn-lg btn-block' onClick={joinRoom}>Join</button>
                <p className='mt-3 text-light'>Dont have a room id? <span className='text-success p-2' style={{ cursor: 'pointer' }} onClick={genrateRoomId}>New Room</span></p>
              </div>
            </div>
          </div>
          
        </div> */}
        <div className='text-white text-center'>
          <img className='img-fluid d-block py-2' src="/images/logo.png" style={{ maxWidth: '130px' }} alt="Logo" />
        </div>
        <div className='d-flex flex-column flex-md-row mt-5 justify-content-center align-items-center w-100'>

          <div className='col-12 col-md-6 d-flex justify-content-center align-items-center text-white'>
            <div>
              <img className='img-fluid mx-auto d-block mb-3 rounded' src="/images/HomeImage.png" style={{ maxWidth: '85%' }} alt="Home" />
            </div>
          </div>
          <div className="d-flex justify-content-between align-items-center">
    <h5>Welcome, {user?.name}</h5>

    <button
        onClick={handleLogout}
        className="btn btn-danger"
    >
        Logout
    </button>
</div>

          <div className='col-12 col-md-6 d-flex bg-dark justify-content-center align-items-center text-white'>
            <div className='card border-0 p-3 mb-6 bg-dark w-100'>
              <div className='card-body text-center bg-transparent px-5 py-4'>
                <h2 className='text-light text-center mb-3'>Enter The Room Id</h2>
                <div className='form-group mb-3'>
                  <input
                    type='text'
                    className='form-control border-0'
                    placeholder='Room ID'
                    value={roomId}
                    style={{ height: "50px" }}
                    onChange={(e) => setRoomId(e.target.value)}
                  />
                </div>
                <div className='form-group mb-3'>
                  <input
                    // type='text'
                    // className='form-control border-0' // Ensure no border
                    // placeholder='UserName'
                    // value={username}
                    // style={{ height: "50px" }}
                    // onChange={(e) => setUserName(e.target.value)}
                       type="text"
                       className="form-control border-0"
                       placeholder="Username"
                       value={user?.name || ""}
                       readOnly
                  />
                </div>
                <button className='btn btn-success btn-lg w-100' onClick={joinRoom}>Join</button>
                <p className='mt-3 text-light'>
                  Don't have a room id?
                  <span className='text-success p-2' style={{ cursor: 'pointer', fontWeight: "bold" }} onClick={genrateRoomId}> New Room</span>
                </p>
              </div>
            </div>
          </div>


        </div>
      </div>
    </>
  )
}

export default Home