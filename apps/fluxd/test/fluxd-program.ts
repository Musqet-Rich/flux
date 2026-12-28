import type { ChildProcessByStdio } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { onTestFinished } from 'vitest';

const program = fileURLToPath(new URL('../src/index.ts', import.meta.url));

export interface Running {
  child: ChildProcessByStdio<Writable, Readable, Readable>;
  // Everything it wrote until this is in it.
  until: (text: string) => Promise<string>;
  ended: Promise<{ code: number | null; signal: string | null; out: string; error: string }>;
}

// fluxd as a program, on this data folder and with a relay on this machine that is not there.
// Killed after the test if it still runs.
export const fluxdProgram = (home: string, folder: string, ...args: readonly string[]): Running => {
  const child = spawn(process.execPath, [program, ...args], {
    env: { ...process.env, HOME: home, FLUXD_DATA: folder, FLUXD_RELAY: 'http://127.0.0.1:9' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  let out = '';
  let error = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    out += text;
  });
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    error += text;
  });
  const until = async (text: string): Promise<string> => {
    if (out.includes(text)) return out;
    await once(child.stdout, 'data');
    return until(text);
  };
  const ended = (async () => {
    await once(child, 'close');
    return { code: child.exitCode, signal: child.signalCode, out, error };
  })();
  return { child, until, ended };
};
