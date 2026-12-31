import { spawn } from 'node:child_process';

// Starts a program that goes on when the agent is gone, as a server that it has begun does. One of
// Node's, as macOS shows nobody the environment of its own programs, such as `sleep`, and by that fluxd
// knows which session has left it. It ends by itself should a test fail, but not before any test is over:
// else it could seem to have been ended.
export const leaveProgram = (): string => {
  const args = ['-e', 'setTimeout(() => {}, 600_000)'];
  const program = spawn(process.execPath, args, { detached: true, stdio: 'ignore' });
  program.unref();
  return String(program.pid);
};
