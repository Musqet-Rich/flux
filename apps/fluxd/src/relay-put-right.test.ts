// @full-writes
import { expect, test } from 'vitest';

import { atTerminal } from '../test/at-terminal.ts';
import { callBox } from '../test/real-relay.ts';
import { joined, wholeBox } from '../test/whole-box.ts';
import { openBox } from './open-box.ts';
import { startBox } from './start-box.ts';

test(
  'a box that a wrong setting took away from its apps is brought back at its terminal',
  async () => {
    const { relay, home, folder, app, box } = await wholeBox();
    const before = await openBox(folder);
    const value = ['http://127.0.0.1:9'];
    before.log.store.append([{ kind: 'setting', body: { name: 'relays', value } }]);
    before.close();
    const caller = await callBox(relay, app, box);
    const env = { FLUXD_RELAY: relay.url.origin };
    const running = await startBox({ env, home, warn: () => {}, fault: () => {} });
    const at = atTerminal(folder, 'relay', 'clear');
    await at.answer('(yes/no)', 'yes');
    expect(await at.code).toBe(0);
    await joined(caller);
    expect(await caller.greet()).toMatchObject({ type: 'members' });
    await running.close();
  },
  // It waits some seconds before it moves, and writes to a real disk.
  30_000,
);
