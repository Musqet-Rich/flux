import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';

import { leaveNothing } from '../leave-nothing.ts';
import { processNumber } from '../process-number.ts';

export interface Running {
  readonly pid: number;
  readonly relay: string;
  // Ends the program with what it has started.
  readonly end: () => Promise<void>;
  // Ends only what it has started.
  readonly endStarted: () => Promise<void>;
  // Has the relay take questions and answer none.
  readonly hang: () => void;
  // Closes the relay.
  readonly hangUp: () => void;
}

// Ends with whoever started it, however that ends.
const started = 'process.stdin.resume().on("end", () => process.exit()); console.log("runs")';
// Starts that one, and ends it once it is told anything.
const program = `
  const { spawn } = require('node:child_process');
  const one = spawn(process.execPath, ['-e', ${JSON.stringify(started)}], { stdio: ['pipe', 'inherit', 'inherit'] });
  process.stdin.once('data', () => one.kill('SIGKILL'));
  one.once('exit', () => console.log('ended'));
`;

// A program that runs, and a relay that answers.
export const running = async (t: TestContext): Promise<Running> => {
  const child = spawn(process.execPath, ['-e', program], { stdio: ['pipe', 'pipe', 'inherit'] });
  leaveNothing.running(child);
  t.after(() => child.kill('SIGKILL'));
  await once(child.stdout, 'data');
  let isHanging = false;
  const server = createServer((_, answer) => {
    if (!isHanging) answer.end('ok');
  });
  const hangUp = (): void => {
    server.close();
    server.closeAllConnections();
  };
  t.after(hangUp);
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const { port } = server.address() as AddressInfo;
  return {
    pid: processNumber(child.pid),
    relay: `http://127.0.0.1:${String(port)}`,
    hang: () => {
      isHanging = true;
    },
    hangUp,
    end: async () => {
      child.kill('SIGKILL');
      // Its output is closed only once the other one is gone too.
      await once(child, 'close');
    },
    endStarted: async () => {
      child.stdin.write('end it');
      await once(child.stdout, 'data');
    },
  };
};
