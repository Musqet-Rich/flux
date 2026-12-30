import type { QueueItem } from '@flux/protocol';
import { expect, test } from 'vitest';

import { dueMessages } from './due-messages.ts';
import type { SessionLog } from './session-log.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

const wake: QueueItem = {
  id: A,
  from: 'flux',
  what: 'pull_request',
  mode: 'queue',
  status: 'waiting',
  message: { text: 'The checks are done.' },
};

test('behind a message whose files are late it waits, and "carry on" does not', () => {
  const file = { id: 'a file', name: 'a.txt', type: 'text/plain', size: 3 };
  const late = { ...wake, from: 'operator', message: { text: 'x', attachments: [file] } };
  const own = { ...wake, id: B, what: 'carry_on' };
  const queue = [late, wake, own].map((body) => ({ body, time: 1000 }));
  const session = { session: 'a session' } as SessionLog;
  const parts = {
    log: { queue: () => queue },
    attachments: { path: () => {}, at: () => 1000 },
    now: () => 1000,
  } as unknown as Parameters<typeof dueMessages>[0];
  expect(dueMessages(parts, session).due).toEqual([own]);
});
