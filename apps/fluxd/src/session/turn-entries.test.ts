import { expect, test } from 'vitest';

import { type GivenMessage, turnEntries } from './turn-entries.ts';
import type { SessionLog } from './session-log.ts';
import { Turn } from './turn.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

const givenMessage = (id: string): GivenMessage => ({
  item: {
    id,
    from: 'app:one',
    mode: 'queue',
    status: 'given',
    turn: null,
    message: null,
  },
  message: { text: 'hello' },
  sent: true,
  saidRead: false,
});

test.each([
  ['none of two was read', [A, B], [], true],
  ['one was read and one was not', [A, B], [A], false],
  ['both were read', [A, B], [A, B], false],
  ['nothing was given', [], [], false],
])('whether a cut turn may be tried again: %s', (_, ids, read, isUntouched) => {
  const turn = new Turn('a session', { id: 'a turn', openedBy: 'message' }, () => {});
  const given = ids.map((id) => givenMessage(id));
  const history = { read: new Set(read), doubtful: false };
  expect(turnEntries.isUntouched(turn, { given, history })).toBe(isUntouched);
});

test('why a session waits is written once, and again when it is something else', () => {
  const state = { run: 'waiting_for_account', why: 'no_account', doing: 'none' } as const;
  const kinds = { change: () => ({ kind: 'session.state' }), entry: () => ({ kind: 'note' }) };
  const log = { state: () => state, ...kinds } as unknown as SessionLog;
  const { run, why } = state;
  expect(turnEntries.waits(log, { run, why }, 'More about it.')).toEqual([]);
  expect(turnEntries.waits(log, { run, why: 'service' }, 'More about it.')).toHaveLength(2);
});
