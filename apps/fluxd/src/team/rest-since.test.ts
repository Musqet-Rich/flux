import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type Resting, restSince } from './rest-since.ts';

const state = (more: Partial<SessionState> = {}): SessionState => ({
  run: 'finished',
  doing: 'none',
  ...more,
});
const one = (more: Partial<Resting> = {}): Resting => ({
  state: state(),
  queued: 0,
  changed: 5,
  members: [],
  ...more,
});
const pullRequest = (waits: boolean): Resting =>
  one({ state: state({ pullRequests: [{ id: 'x#1', state: 'open', waits }] }) });

test.each<[string, Resting, number | undefined]>([
  ['its turn is over', one(), 5],
  ['it asks something', one({ state: state({ run: 'needs_you', why: 'question' }) }), 5],
  ['its pull request is open, and it does not wait for it', pullRequest(false), 5],
  ['it waits for its pull request', pullRequest(true), undefined],
  ['a turn', one({ state: state({ run: 'working', doing: 'turn' }) }), undefined],
  ['it compacts', one({ state: state({ doing: 'compact' }) }), undefined],
  ['no account', one({ state: state({ run: 'waiting_for_account' }) }), undefined],
  ['something in its queue', one({ queued: 1 }), undefined],
  [
    'something in the background',
    one({ state: state({ background: [{ id: 'a', title: 'x' }] }) }),
    undefined,
  ],
  ['it has not begun', one({ state: undefined }), undefined],
  ['one below it works', one({ members: [one(), one({ queued: 1 })] }), undefined],
  ['one below it came to rest later', one({ members: [one({ changed: 9 }), one()] }), 9],
])('%s', (_, member, since) => {
  expect(restSince(member)).toBe(since);
});
