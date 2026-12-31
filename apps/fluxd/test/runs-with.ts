import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { expect, onTestFinished } from 'vitest';

// Starts a program that has this path in its command line, and gives its number. It ends with the test.
export const runsWith = async (
  path: string,
  env: Readonly<Record<string, string>> = {},
): Promise<number> => {
  const child = spawn(
    process.execPath,
    ['-e', 'process.stdin.resume(); console.log("runs")', path],
    { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'ignore'] },
  );
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  await once(child.stdout, 'data');
  expect.assert(child.pid !== undefined);
  return child.pid;
};
