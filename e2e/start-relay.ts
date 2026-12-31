import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import type { TestContext } from 'node:test';

import { built } from './built.ts';
import { leaveNothing } from './test/leave-nothing.ts';

// The built relay, or another build of it, on a free port, with these settings. Killed after the
// test if it is still there.
export const startRelay = async (
  t: TestContext,
  settings: Record<string, string>,
  file = built('relay'),
): Promise<{ relay: ChildProcess; address: string; exited: Promise<unknown[]> }> => {
  const relay = spawn(process.execPath, [file], {
    env: { ...process.env, FLUX3_RELAY_PORT: '0', FLUX3_APP_DIR: '', ...settings },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  leaveNothing.running(relay);
  t.after(() => {
    relay.kill('SIGKILL');
  });
  const exited = once(relay, 'exit');
  // A relay that dies before it listens closes its output, which ends this loop with no address.
  let address: string | undefined;
  for await (const line of createInterface({ input: relay.stdout })) {
    address = /listening on (http:\S+)$/u.exec(line)?.[1];
    if (address !== undefined) break;
  }
  assert.ok(address !== undefined, 'the relay never said where it listens');
  return { relay, address, exited };
};
