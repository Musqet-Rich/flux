import type { WebSocket } from 'ws';

export interface SilenceOptions {
  pingMs: number;
  silentMs: number;
}

// Closes a connection from which nothing has come for a while: a box that went to sleep or a phone
// that lost its network says no goodbye, and would hold its place. Every WebSocket client answers
// pings by itself, so one that is there is never silent.
export const watchSilence = (socket: WebSocket, { pingMs, silentMs }: SilenceOptions): void => {
  const silence = setTimeout(() => {
    // We are the ones not listening. Its host is slow, and is watched itself.
    if (socket.isPaused) silence.refresh();
    else socket.terminate();
  }, silentMs);
  const pings = setInterval(() => {
    socket.ping();
  }, pingMs);
  const heard = (): void => {
    silence.refresh();
  };
  socket.on('message', heard);
  socket.on('pong', heard);
  socket.on('close', () => {
    clearTimeout(silence);
    clearInterval(pings);
  });
};
