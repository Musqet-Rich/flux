import { spawn } from 'node:child_process';
import { onTestFinished } from 'vitest';

import type { OnFinished } from './temp-folder.ts';

export interface KeptAlive {
  // With what each start ended so far.
  readonly ends: readonly (number | string | null)[];
  // All that was said, by one after the other.
  readonly out: () => string;
  // Until this was said so many times.
  readonly until: (text: string, times?: number) => Promise<void>;
}

// What launchd does with the service of fluxd: starts the program again whenever it ends, until the test
// is over. No more than a few times, or a fault would do it for ever.
export const keptAlive = (
  program: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  onFinished: OnFinished = onTestFinished,
): KeptAlive => {
  const ends: (number | string | null)[] = [];
  let out = '';
  let heard = Promise.withResolvers<void>();
  const hear = (text: string): void => {
    out += text;
    heard.resolve();
    heard = Promise.withResolvers();
  };
  const until = async (text: string, times = 1): Promise<void> => {
    if (out.split(text).length > times) return;
    await heard.promise;
    await until(text, times);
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
  onFinished(() => {
    isOver = true;
    end();
    return Promise.resolve();
  });
  return { ends, out: () => out, until };
};
