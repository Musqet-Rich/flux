import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import type { TestContext } from 'node:test';

import { built } from '../../built.ts';

const idOf = (env: Record<string, string>): string => {
  const said = execFileSync(process.execPath, [built('fluxd'), 'members'], {
    encoding: 'utf8',
    env,
  });
  const id = /^this box, full box, .*\n\s+id ([\w-]{22})$/mu.exec(said)?.[1];
  if (id === undefined) throw new TypeError('it does not say the id of this box');
  return id;
};

// Goes into the room of this box at a relay where the box is not yet. Gives what waits until it is there.
// fluxd moves some seconds after it was told to, and an app that comes sooner gives up its link.
export const boxAtRelay = async (
  t: TestContext,
  env: Record<string, string>,
  address: string,
): Promise<() => Promise<void>> => {
  const guest = new WebSocket(`${address.replace('http:', 'ws:')}/v3/${idOf(env)}`);
  t.after(() => {
    guest.close();
  });
  const [isAway, isThere] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  guest.addEventListener('message', ({ data }) => {
    if (data === '{"type":"no_host"}') isAway.resolve();
    if (data === '{"type":"host_joined"}') isThere.resolve();
  });
  await once(guest, 'open');
  guest.send(JSON.stringify({ v: 3, role: 'guest' }));
  await isAway.promise;
  return async () => {
    await isThere.promise;
    guest.close();
  };
};
