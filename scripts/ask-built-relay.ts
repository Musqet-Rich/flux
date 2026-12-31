import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import { BuildError } from './build-error.ts';

const textIn = (from: unknown, key: string): unknown =>
  typeof from === 'object' && from !== null ? Reflect.get(from, key) : undefined;

// Starts a built relay for a moment, on this machine only, and asks it which build it is. A
// development build has no commit.
export const askBuiltRelay = async (
  file: string,
): Promise<{ version: string; commit: string | null }> => {
  const relay = spawn(process.execPath, [file], {
    env: { FLUX3_RELAY_PORT: '0' },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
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
  } finally {
    relay.kill('SIGKILL');
  }
};
