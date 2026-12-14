import { io } from 'socket.io-client';

let socket;
export function connectSocket(token) {
  if (socket) socket.disconnect();
  socket = io(import.meta.env.VITE_SOCKET_URL, { auth: { token }, transports: ['websocket'] });
  return socket;
}
export function getSocket() { return socket; }
export function disconnectSocket() { socket?.disconnect(); socket = undefined; }
