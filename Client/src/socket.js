import { BACKEND_URL } from "./backend";
import {io} from 'socket.io-client';

export const initsocket =async ()=>{
    const option ={
        'force new connection': true,
        reconnectionAttempts :Infinity,
        timeout: 10000,
        transports: ['websocket'],
        withCredentials: true  
    
    }
    return io(BACKEND_URL || window.location.origin, option);
};