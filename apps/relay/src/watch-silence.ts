import type { WebSocket } from 'ws';

export interface SilenceOptions {
  pingMs: number;
  silentMs: number;
}

export interface SilenceWatch {
  // Something that waited for the other side has left.
  onLeft: () => void;
}

// Closes a connection that shows no life for a while: a box that went to sleep or a phone that
// lost its network says no goodbye, and would hold its place. Every WebSocket client answers pings
// by itself, so one that is there is never silent.
//
// While something waits for it, only taking that counts. Its answers to pings are late then, as
// the pings wait too, and a slow phone must not be closed for it. And one that takes nothing must
// not hold the relay's memory by talking.
export const watchSilence = (
  socket: WebSocket,
  isWaiting: () => boolean,
  { pingMs, silentMs }: SilenceOptions,
): SilenceWatch => {
  const silence = setTimeout(() => {
    // We are the ones not listening. Its host is slow, and is watched itself.
    if (socket.isPaused && !isWaiting()) silence.refresh();
    else socket.terminate();
  }, silentMs);
  const pings = setInterval(() => {
    socket.ping();
  }, pingMs);
  const heard = (): void => {
    if (!isWaiting()) silence.refresh();
  };
  socket.on('message', heard);
  socket.on('pong', heard);
  socket.on('close', () => {
    clearTimeout(silence);
    clearInterval(pings);
  });
  return {
    onLeft: () => {
      silence.refresh();
    },
  };
};
