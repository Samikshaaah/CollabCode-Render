import React, { useEffect, useRef, useState ,useMemo} from 'react'
import Client from './Client.js'
import Editor from './Editor.js'
import { useAuth } from "../context/AuthContext";
import { initsocket } from '../socket.js';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { MdOutlineContentCopy } from "react-icons/md";
import { RiLogoutCircleLine } from "react-icons/ri";
import { AiOutlineAudioMuted } from "react-icons/ai";
import { AiFillAudio } from "react-icons/ai";
import { FaVideo } from "react-icons/fa6";
import { CiVideoOff } from "react-icons/ci";
import AgoraRTC from 'agora-rtc-sdk-ng';


function Editorpage() {
  const codeRef = useRef("");
  const socketRef = useRef(null);
  const { user,loading } = useAuth();
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [clients, SetClients] = useState([]);


  // Adding Audio Feature
  const [mic, setMic] = useState(true);
  const [rtc,setRtc] = useState({
    localAudioTrack: null,
    client: null,
  });

  // const options = {
  //   appId: "ee307a66fa1345db8099f3613c9e4998",
  //   channel: roomId,
  //   token: null,
  //   uid: Math.floor(Math.random() * 2032),
  // };
  const options = useMemo(() => ({
    appId: "ee307a66fa1345db8099f3613c9e4998",
    channel: roomId,
    token: null,
    uid: Math.floor(Math.random() * 2032),
}), [roomId]);

// Socket.IO Connection and Room Management
useEffect(() => {
    if (loading || !user || !roomId) return;

    let socket;
    let isMounted = true;

    const handleError = (e) => {
        console.log("Socket error:", e);
        toast.error("Socket connection failed", {
            duration: 2000
        });
        navigate("/");
    };
 const handleRoomError = ({ message }) => {
    toast.error(message, {
        duration: 3000
    });

    navigate("/");
};
    const init = async () => {
        try {
            socket = await initsocket();

            // If component unmounted before socket connected
            if (!isMounted) {
                socket.disconnect();
                return;
            }

            socketRef.current = socket;

            socket.on("connect_error", handleError);
            socket.on("connect_failed", handleError);
            socket.on("room-error", handleRoomError);
            // Socket.IO drops room membership on disconnect.
            const join = () => socket.emit("join-room", { roomId });
            socket.on("connect", join);
            if (socket.connected) join();

            // When another user joins
            socket.on("joined-room", ({ clients, username, socketId }) => {
                if (username !== user.name) {
                    toast.success(`${username} has joined the room`, {
                        duration: 2000
                    });
                }

                SetClients(clients);

                // Only an existing peer should initialize the joining editor.
                if (socket.id !== clients[0]?.socketId || socketId === socket.id) return;
                socket.emit("sync-code", {
                    code: codeRef.current,
                    socketId
                });
            });

            // When a user leaves
            socket.on("disconnected", ({ socketId, username }) => {
                toast.success(`${username} left the room`);

                SetClients((prev) =>
                    prev.filter(
                        (client) => client.socketId !== socketId
                    )
                );
            });

        } catch (error) {
            console.error("Socket initialization error:", error);
            handleError(error);
        }
    };

    init();

    // Cleanup when leaving the editor page
    return () => {
        isMounted = false;

        if (socket) {
            socket.off("connect_error", handleError);
            socket.off("connect_failed", handleError);
            socket.off("room-error", handleRoomError);
            socket.off("joined-room");
            socket.off("disconnected");
            socket.disconnect();
        }

        socketRef.current = null;
    };

}, [roomId, user, loading, navigate,socketRef]);

// Agora Voice Chat Initialization
useEffect(() => {
    if (loading || !user || !roomId) return;

    let client;
    let localAudioTrack;
    let isMounted = true;

    const startAgora = async () => {
        try {
            client = AgoraRTC.createClient({
                mode: "rtc",
                codec: "vp8"
            });

            // Listen for other users publishing audio
            client.on("user-published", async (remoteUser, mediaType) => {
                try {
                    await client.subscribe(remoteUser, mediaType);

                    if (mediaType === "audio") {
                        remoteUser.audioTrack.play();
                        console.log("Remote user audio connected");
                    }
                } catch (error) {
                    console.error("Remote audio error:", error);
                }
            });

            client.on("user-unpublished", (remoteUser) => {
                console.log("User unpublished:", remoteUser.uid);
            });

            // Join Agora channel
            await client.join(
                options.appId,
                options.channel,
                options.token,
                options.uid
            );

            if (!isMounted) {
                await client.leave();
                return;
            }

            // Create microphone audio track
            localAudioTrack =
                await AgoraRTC.createMicrophoneAudioTrack();

            if (!isMounted) {
                localAudioTrack.close();
                await client.leave();
                return;
            }

            // Publish microphone audio
            await client.publish([localAudioTrack]);

            if (isMounted) {
                setRtc({
                    localAudioTrack,
                    client
                });

                setMic(true);
                console.log("Agora voice connected!");
                toast.success("Voice connected!");
            }

        } catch (error) {
            console.error("Agora connection error:", error);
            toast.error("Unable to connect voice chat");
        }
    };

    startAgora();

    // Cleanup
    return () => {
        isMounted = false;

        if (localAudioTrack) {
            localAudioTrack.stop();
            localAudioTrack.close();
        }

        if (client) {
            client.leave().catch(console.error);
        }
    };

}, [roomId, user, loading, options]);


const toggleMic = async () => {
    try {
        if (!rtc.localAudioTrack) {
            toast.error("Microphone is not connected yet");
            return;
        }

        const newMicState = !mic;

        await rtc.localAudioTrack.setEnabled(newMicState);

        setMic(newMicState);

        toast.success(newMicState ? "Microphone On" : "Microphone Muted");

    } catch (error) {
        console.error("Microphone toggle error:", error);
        toast.error("Unable to toggle microphone");
    }
};




  // Toggle mic


  // Toggle Video

  
  const videoOn = false;
const handleToggleVideo = () => {
    toast.error("Feature Coming Soon!");
};


  // selecting value from select options (compiler language)
  const [selectedValue, setSelectedValue] = useState('Java');

  // Step 2: Handle change function
  const handleChange = (event) => {
    setSelectedValue(event.target.value);
  };

  // console.log(selectedValue);

  

 


if (loading) {
    return <h3>Checking authentication...</h3>;
}

if (!user) {
    navigate("/login", { replace: true });
    return null;
}
 


  const copyRoomId = async () => {
    try {
      await navigator.clipboard.writeText(roomId);
      toast.success("RoomId copied successfully", { duration: 2000 });
    } catch (error) {
      toast.error("Unable to copy room id", { duration: 2000 });
    }
  }

  const leaveRoom = async () => {
    navigate('/');
  }


  return (
    <>
      <div className='container-fluid vh-100'>
        <div className='row '>

          <div className='col-md-2 bg-dark text-light d-flex flex-column' style={{ boxShadow: "2px 0px 4px rgba(0,0,0,0.1)" }}>
            <img
    className='img-fluid mx-md-auto d-block mb-3 mt-3'
    src="/images/logo.png"
    alt="CollabCode Logo"
    style={{ maxWidth: '120px', marginTop: "0px" }}
/>
            <hr style={{ marginTop: "-0rem" }} />
            <div className='d-flex flex-column overflow-auto mb-3'>
              {clients.map((client) => (
                <Client key={client.socketId} username={client.username} />
              ))}
            </div>

            <div className='mt-auto d-none d-md-block'>
              <hr style={{}} />
              <p className='text-center text-secondary'>Created by Samiksha</p>
            </div>3
          </div>


          <div className='col-md-10  text-light d-flex flex-column ' >

            <div className='w-full py-2 px-2 bg-dark d-flex justify-content-between'>

              <div className='w-1/3' style={{width: "160px"}}>
                <select id="mySelect" value={selectedValue} onChange={handleChange} className="form-select" aria-label="Default select example">
                  <option value="Java">Java</option>
                  <option value="Cpp">C++</option>
                  <option value="C">C</option>
                  <option value="Python">Python</option>
                </select>
              </div>

              <div className='cursor-pointer d-flex mx-3'>

                <div className='mx-3 text-danger my-auto' style={{ cursor: "pointer" }}>
                  <div onClick={toggleMic} data-toggle="tooltip" data-placement="top" title={`${mic ? "Mic Off" : "Mic On"}`}>
                    {mic ?
                      <AiFillAudio size={"25px"} className='d-sm-inline' />
                      :
                      <AiOutlineAudioMuted style={{ color: "green" }} size={"25px"} />
                    }
                  </div>
                </div>


                <div className='d-none d-sm-block mx-3 text-danger my-auto' style={{ cursor: "pointer" }}>
                  <div onClick={handleToggleVideo} data-toggle="tooltip" data-placement="top" title={`${videoOn ? "Video Off" : "Video On"}`}>
                    {videoOn ?
                      <FaVideo style={{ font: "bold" }} size={"25px"} />
                      :
                      <CiVideoOff style={{ color: "green" }} size={"25px"} />
                    }
                  </div>
                </div>

                <div className='mx-3 text-success' style={{ cursor: "pointer" }}>
                  <button type="button" className='btn btn-success' data-toggle="tooltip" data-placement="top" title="Copy RoomId" onClick={copyRoomId}>
                    <MdOutlineContentCopy size={"20px"} />
                  </button>
                </div>
                <div className='mx-2 text-danger' style={{ cursor: "pointer" }}>
                  <button type="button" className='btn btn-danger' data-toggle="tooltip" data-placement="top" title="Leave Room" onClick={leaveRoom}>
                    <RiLogoutCircleLine size={"20px"} />
                  </button>
                </div>
              </div>
            </div>

            < Editor socketRef={socketRef} lang={selectedValue} roomId={roomId} onCodeChange={(code) => codeRef.current = code} />
          </div>
        </div>
      </div>
    </>
  )
}

export default Editorpage
