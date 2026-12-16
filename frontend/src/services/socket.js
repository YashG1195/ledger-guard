import { io } from 'socket.io-client';

let socket;
export function connectSocket(token) {
  if (socket) socket.disconnect();
  const apiUrl = import.meta.env.VITE_API_URL;
  const socketOrigin = new URL(apiUrl, window.location.origin).origin;
  socket = io(socketOrigin, { auth: { token } });
  return socket;
}
export function getSocket() { return socket; }
export function disconnectSocket() { socket?.disconnect(); socket = undefined; }
