import type { ChildProcessByStdio } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Readable } from 'node:stream';
import type { TestContext } from 'node:test';

import { leaveNothing } from './leave-nothing.ts';

const onlyHere = pathToFileURL(join(import.meta.dirname, 'only-here.ts')).href;
const script = join(import.meta.dirname, '../../scripts/start.ts');

interface Place {
  home: string;
  env: Record<string, string>;
}

const madeUpHome = async (t: TestContext): Promise<Place> => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'flux3-start-')));
  leaveNothing.onDisk(home);
  t.after(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));
  return {
    home,
    env: {
      HOME: home,
      PATH: '/usr/bin:/bin',
      FLUX3_RELAY_PORT: '0',
      NODE_OPTIONS: `--import=${onlyHere}`,
      // Nobody is there. If the script failed to name its own, fluxd would go to the public one.
      FLUXD_RELAY: 'http://127.0.0.1:9',
    },
  };
};

export interface Started {
  child: ChildProcessByStdio<null, Readable, Readable>;
  // Everything it has said, once this is in it or it has ended.
  until: (text: string) => Promise<string>;
  ended: Promise<{ code: unknown; said: string }>;
}

const start = (t: TestContext, env: Place['env'], file = script): Started => {
  const child = spawn(process.execPath, [file], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  leaveNothing.running(child, 'SIGTERM');
  const heard: string[] = [];
  const closed = once(child, 'close');
  const until = async (text: string): Promise<string> => {
    const said = heard.join('');
    if (said.includes(text) || child.exitCode !== null) return said;
    await Promise.race([once(child.stdout, 'data'), once(child.stderr, 'data'), closed]);
    return until(text);
  };
  for (const out of [child.stdout, child.stderr]) {
    out.setEncoding('utf8').on('data', (text: string) => {
      heard.push(text);
    });
  }
  // What it started has groups of its own, and would outlive a test that failed.
  t.after(() => {
    child.kill('SIGINT');
    child.kill('SIGTERM');
  });
  return {
    child,
    until,
    ended: closed.then(() => ({ code: child.exitCode, said: heard.join('') })),
  };
};

// `scripts/start.ts` in a home of its own.
export const startScript = { file: script, madeUpHome, start };
