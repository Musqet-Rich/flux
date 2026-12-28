import type { WebSocket } from 'ws';

export interface FakeSocket {
  socket: WebSocket;
  // What `ws` was given or told.
  got: unknown[];
  // Whether the system takes data at once.
  isFull: boolean;
  // The oldest that `ws` still has leaves, or fails.
  leave: (error?: Error) => void;
  // How many `ws` still has.
  held: () => number;
}

// Stands in for `ws` where a test decides when data leaves.
export const fakeSocket = (): FakeSocket => {
  const got: unknown[] = [];
  const waiting: ((error?: Error) => void)[] = [];
  const fake: FakeSocket = {
    got,
    isFull: false,
    leave: (error) => waiting.shift()?.(error),
    held: () => waiting.length,
    socket: {
      get bufferedAmount() {
        return fake.isFull ? 1 : 0;
      },
      send: (data: string | Uint8Array, options: object, sent: (error?: Error) => void) => {
        got.push({ data: typeof data === 'string' ? data : data.length, ...options });
        waiting.push(sent);
      },
      close: (code: number, reason: string) => got.push([code, reason]),
      terminate: () => got.push('terminate'),
    } as unknown as WebSocket,
  };
  return fake;
};
