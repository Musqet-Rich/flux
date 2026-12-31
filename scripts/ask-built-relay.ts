import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import { BuildError } from './build-error.ts';
import { NoAnswer } from './release/no-answer.ts';

const textIn = (from: unknown, key: string): unknown =>
  typeof from === 'object' && from !== null ? Reflect.get(from, key) : undefined;

// Starts a built relay for a moment, on this machine only, and asks it which build it is. A
// development build has no commit. One that says nothing within `patience`, in milliseconds, is ended,
// and then nothing is known of it.
export const askBuiltRelay = async (
  file: string,
  patience = 30_000,
): Promise<{ version: string; commit: string | null }> => {
  const relay = spawn(process.execPath, [file], {
    env: { FLUX3_RELAY_PORT: '0' },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  let isLate = false;
  const timer = setTimeout(() => {
    isLate = true;
    // This also ends the lines that are read below, and the answer.
    relay.kill('SIGKILL');
  }, patience);
  try {
    let address: string | undefined;
    for await (const line of createInterface({ input: relay.stdout })) {
      address = /listening on (http:\S+)$/u.exec(line)?.[1];
      if (address !== undefined) break;
    }
    if (address === undefined) throw new BuildError(`${file} does not start. Is it built?`);
    const answer: unknown = await (await fetch(`${address}/healthz`)).json();
    const [version, commit] = [textIn(answer, 'version'), textIn(answer, 'commit')];
    if (typeof version !== 'string' || (typeof commit !== 'string' && commit !== null)) {
      throw new BuildError(`${file} does not say which build it is.`);
    }
    return { version, commit };
  } catch (error) {
    if (isLate) throw new NoAnswer(`${file} gives no answer within ${patience / 1000} seconds.`);
    throw error;
  } finally {
    clearTimeout(timer);
    relay.kill('SIGKILL');
  }
};
