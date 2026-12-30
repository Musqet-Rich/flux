import type { QueueItem } from '@flux/protocol';
import { expect, test } from 'vitest';

import { sendWays } from './send-ways.ts';

const held: QueueItem = { id: 'm1', from: 'operator', mode: 'steer', status: 'held' };
const idle = { isWorking: false, queue: [], asleep: undefined };

test('there is a choice while the agent works or messages wait, and else none', () => {
  expect(sendWays('steer', idle)).toBeUndefined();
  expect(sendWays('steer', { ...idle, isWorking: true })?.choice?.name).toBe('Queue instead');
  const waiting = { ...idle, queue: [{ ...held, status: 'waiting' as const }] };
  expect(sendWays('queue', waiting)).toMatchObject({
    says: 'Send: it waits for its turn.',
    choice: { name: 'Steer instead' },
  });
});

test('says what else a send does: it lets go of what is held, and waits for a box that is away', () => {
  expect(sendWays('queue', { ...idle, queue: [held] })?.says).toBe(
    'Send: it waits for its turn. The held messages go on too.',
  );
  expect(sendWays('steer', { ...idle, asleep: 'Kitchen' })).toEqual({
    says: 'Kitchen is away, so it waits until that is back.',
    choice: undefined,
  });
});
