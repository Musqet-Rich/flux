import { spawn } from 'node:child_process';
import { onTestFinished } from 'vitest';

export interface KeptAlive {
  // With what each start ended so far.
  readonly ends: readonly (number | string | null)[];
  // All that was said, by one after the other.
  readonly out: () => string;
}

// What launchd does with the service of fluxd: starts the program again whenever it ends, until the test
// is over. No more than a few times, or a fault would do it for ever.
export const keptAlive = (
  program: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
): KeptAlive => {
  const ends: (number | string | null)[] = [];
  let out = '';
  const hear = (text: string): void => {
    out += text;
  };
  let isOver = false;
  const start = (): (() => void) => {
    const child = spawn(program, args, { env, cwd: '/', stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.setEncoding('utf8').on('data', hear);
    child.stderr.setEncoding('utf8').on('data', hear);
    child.once('close', (code, signal) => {
      ends.push(code ?? signal);
      if (!isOver && ends.length < 4) end = start();
    });
    return () => {
      child.kill('SIGKILL');
    };
  };
  let end = start();
  onTestFinished(() => {
    isOver = true;
    end();
  });
  return { ends, out: () => out };
};
