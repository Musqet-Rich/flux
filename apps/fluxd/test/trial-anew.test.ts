import type { KnownEntry } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialAnew } from './trial-anew.ts';
import { type Tried, waysOf } from './trial-ways.ts';

const { queue, opens, report, settles, cleared, rests } = madeEntries;

// Its agent has this message in that turn, and was told of its team.
const starts = (time: number, turn: string): KnownEntry =>
  rests(time, {
    doing: 'turn',
    card: { now: 'a', before: null, message: 'order', turn, compacted: null, role: 'lead' },
  });

// It leads one Builder, and its agent got this text. The next wake, if there is one, has the report "old".
const wrongIn = (entries: readonly KnownEntry[], text: string): string[] => {
  const tried = {
    entries,
    read: ['order', 'next'],
    texts: new Map([
      ['order', `Your team now, as \`flux_read\` shows it:\n${text}`],
      ['next', 'Report old'],
    ]),
    team: { directors: [], members: new Map([['one', ['builder']]]) },
    noted: [],
  } as unknown as Tried;
  return trialAnew(tried, waysOf(tried));
};

const given = (time: number, turn: string): KnownEntry[] => [
  queue(time, { id: 'order', from: 'session:boss', turn }),
  opens(time, turn, 'message'),
];
const missing = ['one was cleared, and order does not have report old'];

test('one that came while the agent was being started waits, also if that was tried before', () => {
  const twice = [
    report(1, 'builder', 'old'),
    cleared(2),
    ...given(3, 'first'),
    starts(4, 'first'),
    queue(5, { id: 'order', from: 'session:boss', status: 'waiting' }),
    ...given(6, 'second'),
  ];
  expect(wrongIn([...twice, starts(8, 'second')], '')).toEqual(missing);
  expect(wrongIn([...twice, starts(8, 'second')], 'Report old')).toEqual([]);
  const meanwhile = report(7, 'builder', 'new');
  expect(wrongIn([...twice, meanwhile, starts(8, 'second')], '')).toEqual([]);
  expect(wrongIn([...twice, starts(8, 'second'), meanwhile], '')).toEqual(missing);
});

test('one that is settled while the agent is being started is not in its team any more', () => {
  const asked = [report(1, 'builder', 'old'), cleared(2), ...given(3, 'first')];
  expect(wrongIn([...asked, settles(4, 'builder'), starts(5, 'first')], '')).toEqual([]);
  expect(wrongIn([...asked, starts(4, 'first'), settles(5, 'builder')], '')).toEqual(missing);
});

test('a last report may wait for the next wake if the message is full', () => {
  const ids = Array.from({ length: 20 }, (_, at) => `new-${String(at + 10)}`);
  const log = [
    ...ids.map((id) => report(1, 'builder', id)),
    report(1, 'builder', 'old'),
    cleared(2),
    ...given(3, 'first'),
    starts(4, 'first'),
    queue(5, { id: 'next', what: 'wake' }),
  ];
  const text = ids.map((id) => `Report ${id}`).join('\n');
  expect(wrongIn(log, `${text}\n1 more waits for you`)).toEqual([]);
  expect(wrongIn(log, text)).toEqual(missing);
});
