import type { QueueItem } from '@flux/protocol';
import { expect, test } from 'vitest';

import { dueMessages } from './due-messages.ts';
import type { SessionLog } from './session-log.ts';

const minute = 60_000;
const lead = 'session:its-lead';
const file = { id: 'a file', name: 'a.txt', type: 'text/plain', size: 3 };

const item = (id: string, from: string, more: Partial<QueueItem> = {}): QueueItem => ({
  id,
  from,
  mode: 'queue',
  status: 'waiting',
  message: { text: id },
  ...more,
});
const late = (id: string, from: string): QueueItem =>
  item(id, from, { message: { text: id, attachments: [file] } });

// What may be given of this queue so long after the first word of it, with no file here.
const due = (queue: readonly QueueItem[], after = 0): string[] => {
  const parts = {
    log: { queue: () => queue.map((body) => ({ body, time: 1000 })) },
    attachments: { path: () => {}, at: () => 1000 },
    now: () => 1000 + after,
  } as unknown as Parameters<typeof dueMessages>[0];
  return dueMessages(parts, { session: 'a session' } as SessionLog).due.map(({ id }) => id);
};

test('behind a message whose files are late only what the same sender said waits', () => {
  const queue = [
    item('carry on', 'flux', { what: 'carry_on' }),
    late('with a file', 'operator'),
    item('about it', 'operator'),
    item('order', lead),
    item('news', 'flux', { what: 'pull_request' }),
  ];
  expect(due(queue)).toEqual(['carry on', 'order', 'news']);
  expect(due(queue, 10 * minute - 1)).toEqual(['carry on', 'order', 'news']);
  expect(due(queue, 10 * minute)).toEqual(['carry on', 'about it', 'order', 'news']);
});

test('two managers do not wait for the files of each other', () => {
  const queue = [late('with a file', lead), item('of another', 'session:x'), item('more', lead)];
  expect(due(queue)).toEqual(['of another']);
});

test('what is held is not given, and holds nothing up', () => {
  const queue = [{ ...late('held', lead), status: 'held' as const }, item('order', lead)];
  expect(due(queue)).toEqual(['order']);
});
