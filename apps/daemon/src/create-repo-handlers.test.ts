import { expect, test } from 'vitest';

import type { Peer } from './create-device-channels.ts';
import { createPresence } from './create-presence.ts';
import { createRepoHandlers } from './create-repo-handlers.ts';
import type { HandlerContext } from './handler-context.ts';

// ADR 0061 § 4.2: the handler passes the session through to presence; `visible` is accepted
// and no longer read.

const peer = { fingerprint: 'fp', publicKey: new Uint8Array(), device: null } as Peer;

test('presence.set passes the session through to presence and ignores visible', async () => {
  const presence = createPresence(() => 7);
  const handlers = createRepoHandlers({ presence } as unknown as HandlerContext);
  await handlers['presence.set']({ session: 's1', visible: true }, peer);
  expect(presence.viewing('s1')).toBe(true);
  await handlers['presence.set']({ session: null, visible: true }, peer);
  expect(presence.viewing('s1')).toBe(false);
});
