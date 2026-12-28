import type { Socket } from 'node:net';
import { join } from 'node:path';

// Between a command at the terminal and the fluxd that runs: a socket in the data folder, which only
// this user can enter, and one JSON object on each line. All that is said and asked is made up in
// the running fluxd, so that a newer or older command still works with it.

const mostLetters = 65_536;

const asMessage = (line: string): Record<string, unknown> | undefined => {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === 'object' && value !== null ? { ...value } : undefined;
  } catch {
    return undefined;
  }
};

// Calls `take` for each object that comes. What is none, or is too long, closes the socket.
const read = (socket: Socket, take: (message: Record<string, unknown>) => void): void => {
  let rest = '';
  const takeLine = (line: string): void => {
    const message = asMessage(line);
    if (message === undefined) socket.destroy();
    else take(message);
  };
  socket.setEncoding('utf8');
  socket.on('data', (text: string) => {
    const lines = `${rest}${text}`.split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) if (!socket.destroyed) takeLine(line);
    if (rest.length > mostLetters) socket.destroy();
  });
};

const send = (socket: Socket, message: object): void => {
  if (socket.writable) socket.write(`${JSON.stringify(message)}\n`);
};

const pathIn = (folder: string): string => join(folder, 'terminal.sock');

export const terminalSocket = { pathIn, read, send };
