import { expect, test } from 'vitest';

import type { Peer } from './create-device-channels.ts';
import { createPresence } from './create-presence.ts';
import { createRepoHandlers } from './create-repo-handlers.ts';
import type { HandlerContext } from './handler-context.ts';

// ADR 0060 § 5: the handler passes a device's `visible` through to presence, so a foreground
// report marks the operator active.

const peer = { fingerprint: 'fp', publicKey: new Uint8Array(), device: null } as Peer;

test('presence.set passes the session and visible through to presence', async () => {
  const presence = createPresence(() => 7);
  const handlers = createRepoHandlers({ presence } as unknown as HandlerContext);
  await handlers['presence.set']({ session: 's1' }, peer);
  expect([presence.viewing('s1'), presence.foregroundAt()]).toEqual([true, null]);
  await handlers['presence.set']({ session: 's1', visible: true }, peer);
  expect(presence.foregroundAt()).toBe(7);
});
