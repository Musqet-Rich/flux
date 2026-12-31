import type { SessionRow, SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeRow, madeState, noon } from '../../test/made-row.ts';
import { whatBecomes } from './what-becomes.ts';

const from = { now: noon, removesMerged: true, isAsleep: false };
const row = (state: Partial<SessionState> = {}, more: Partial<SessionRow> = {}): SessionRow =>
  madeRow('one', { state: madeState(state), ...more });

test('a turn that runs ends by itself if it is settled, and is stopped if it is deleted', () => {
  const busy = row({ run: 'working' });
  expect(whatBecomes('settle', busy, from)).toContain('settles when that is done');
  expect(whatBecomes('delete', busy, from)).toBe('Its turn is stopped.');
  expect(whatBecomes('settle', row(), from)).toBe('Nothing is under way in it.');
  expect(whatBecomes('delete', row(), from)).toBe('Its agent is stopped.');
});

test('a message that waits opens it again, one that is held does not, and deleting sends neither', () => {
  expect(whatBecomes('settle', row({}, { queued: 1 }), from)).toBe(
    '1 message is still given to it, and it opens again for that.',
  );
  const held = row({ run: 'needs_you', why: 'held' }, { queued: 2 });
  expect(whatBecomes('settle', held, from)).toBe('2 messages are held, and stay so.');
  expect(whatBecomes('delete', held, from)).toBe('2 messages that wait are not sent.');
});

test('after a Stop what waits is held, whatever the state gives as a reason', () => {
  const turn = { id: 'turn-1', openedBy: 'message', how: 'stopped' } as const;
  expect(whatBecomes('settle', row({ turn }, { queued: 1 }), from)).toBe(
    '1 message is held, and stays so.',
  );
  const cut = row({ run: 'needs_you', why: 'cut' }, { queued: 1 });
  expect(whatBecomes('settle', cut, from)).toBe('1 message is held, and stays so.');
});

test('a question without an answer and what still runs in the background are said', () => {
  const asks = row({ run: 'needs_you', why: 'question' });
  expect(whatBecomes('settle', asks, from)).toBe('It asks something that has no answer yet.');
  const runs = row({ background: [{ id: 'one', title: 'npm test', since: noon }] });
  expect(whatBecomes('settle', runs, from)).toBe('What it left running is stopped.');
  expect(whatBecomes('delete', runs, from)).toBe('What it left running is stopped.');
});

test('what it left running goes on if a message opens the session again, and not if that is held', () => {
  const background = [{ id: 'one', title: 'npm test', since: noon }];
  const waits = row({ background }, { queued: 1 });
  expect(whatBecomes('settle', waits, from)).toContain('What it left running goes on.');
  expect(whatBecomes('delete', waits, from)).toContain('What it left running is stopped.');
  const held = row({ background, run: 'needs_you', why: 'held' }, { queued: 1 });
  expect(whatBecomes('settle', held, from)).toContain('What it left running is stopped.');
});

const pull = (state: 'merged' | 'open', waits = false) =>
  ({ id: 'example.invalid/a#1', state, head: 'abc', waits }) as const;

test('a wait for a pull request ends with it, but not if a message opens the session again', () => {
  const pullRequests = [pull('open', true)];
  const ends = 'It no longer waits for its pull request.';
  expect(whatBecomes('settle', row({ pullRequests }), from)).toBe(ends);
  expect(whatBecomes('delete', row({ pullRequests }), from)).toBe(ends);
  expect(whatBecomes('settle', row({ pullRequests }, { queued: 1 }), from)).not.toContain(ends);
  expect(whatBecomes('settle', row({ pullRequests: [pull('open')] }), from)).not.toContain(ends);
});

test('a worktree goes by the rules for one session', () => {
  const repo = { remote: 'example.invalid/a', folder: null };
  const at = (state: 'merged' | 'open') => row({ folder: '/w', repo, pullRequests: [pull(state)] });
  expect(whatBecomes('settle', at('merged'), from)).toContain('Its worktree goes');
  expect(whatBecomes('settle', at('merged'), { ...from, removesMerged: false })).toBe(
    'Its worktree stays.',
  );
  expect(whatBecomes('settle', at('open'), from)).toBe('Its worktree stays.');
  expect(whatBecomes('delete', at('open'), from)).toContain('goes after 7 days');
  // A folder of the person's own is not spoken of.
  expect(whatBecomes('delete', row({ folder: '/w' }), from)).toBe('Its agent is stopped.');
});

test('what a sleeping box has to do waits until it wakes', () => {
  expect(whatBecomes('delete', row(), { ...from, isAsleep: true })).toMatch(
    /Its box is asleep, and does its part when it wakes\.$/u,
  );
});
