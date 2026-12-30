import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { PretendSessions } from './pretend-sessions.ts';
import { whyNotFresh } from './why-not-fresh.ts';

type Waiting = ReturnType<PretendSessions['waiting']>;

const waits = (more: object = {}): Waiting =>
  [{ body: { id: 'one', from: 'operator', ...more } }] as unknown as Waiting;
const why = (state: Partial<SessionState>, waiting: Waiting = []): string | undefined =>
  whyNotFresh({ state: () => state as SessionState, waiting: () => waiting }, 'session');
const request = (state: 'open' | 'merged'): Partial<SessionState> => ({
  pullRequests: [{ id: 'github.com/team/web#1', state, waits: false }],
});

test.each<[string | undefined, string, Partial<SessionState>, Waiting]>([
  ['in_turn', 'at work', { doing: 'turn' }, []],
  ['in_turn', 'something it left runs', { background: [{ id: 'b', title: 'a', since: 1 }] }, []],
  ['messages_wait', 'a message waits', {}, waits()],
  [undefined, 'only "carry on" waits', {}, waits({ from: 'flux', what: 'carry_on' })],
  ['pull_request_open', 'a pull request is open', request('open'), []],
  [undefined, 'its pull request is merged', request('merged'), []],
])('%s if %s', (code, _, state, waiting) => {
  expect(why(state, waiting)).toBe(code);
});
