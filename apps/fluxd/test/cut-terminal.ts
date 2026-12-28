import { once } from 'node:events';
import { connect } from 'node:net';
import { join } from 'node:path';

// A command whose program is killed once fluxd has said something.
export const cutTerminal = async (folder: string, ...args: readonly string[]): Promise<void> => {
  const socket = connect(join(folder, 'terminal.sock'));
  socket.write(`${JSON.stringify({ args })}\n`);
  await once(socket, 'data');
  socket.destroy();
};
