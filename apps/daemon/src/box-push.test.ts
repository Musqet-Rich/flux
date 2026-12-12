import { expect, test } from 'vitest';

import { boxPush } from './box-push.ts';
import type { ScheduledPush } from './create-notifier.ts';

// ADR 0060: the box's own pushes are offered to the schedule, keyed by the session's latest event.

test('a late idle is progress, anything else "needs you", keyed by the latest seq', async () => {
  const offered: ScheduledPush[] = [];
  const push = boxPush(
    (session) => session.length + 6,
    (scheduled) => {
      offered.push(scheduled);
      return Promise.resolve();
    },
  );
  await push({ session: 'c', type: 'held', summary: 'still held' });
  await push({ session: 'dd', type: 'idle', summary: 'idle, nothing queued' });
  expect(offered.map((p) => [p.session, p.seq, p.cls, p.message.type])).toEqual([
    ['c', 7, 'needs', 'held'],
    ['dd', 8, 'progress', 'idle'],
  ]);
});
