import type { KnownEntry, TurnHow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialOwnCrash } from './trial-own-crash.ts';

const { queue, ended, opens, goesOn } = madeEntries;
const hour = 3_600_000;

// It finishes what it was given, crashes in a turn of its own so much later, and is told to carry on.
const crash = (
  from: number,
  id: string,
  next: string,
  gap = 0,
  how: TurnHow = 'finished',
): KnownEntry[] => {
  const time = from + gap;
  return [
    opens(from, id, 'carry_on'),
    ended(from, { turn: id, read: [id], how }),
    opens(time, `own-${id}`, 'agent'),
    ended(time, { turn: `own-${id}`, how: 'cut' }),
    queue(time, { id: next, what: 'carry_on', status: 'waiting' }),
    queue(time, { id: next, what: 'carry_on' }),
  ];
};

const loop = (id: string): string =>
  `one crashes in its own turns again and again, and is told to carry on (${id})`;

test('one "carry on" after a crash in a turn of its own is right, and no other soon after it', () => {
  expect(trialOwnCrash({ entries: crash(1, 'work', 'a') })).toEqual([]);
  expect(trialOwnCrash({ entries: [...crash(1, 'work', 'a'), ...crash(2, 'a', 'b')] })).toEqual([
    loop('b'),
  ]);
});

test.each<[TurnHow, string[]]>([
  ['finished', [loop('d')]],
  ['failed', [loop('d')]],
  ['out', []],
])('far apart, a fourth in a row is wrong if the turns before it were: %s', (how, wrong) => {
  const entries = [
    ...crash(0, 'work', 'a', 2 * hour),
    ...crash(2 * hour, 'a', 'b', 2 * hour, how),
    ...crash(4 * hour, 'b', 'c', 2 * hour, how),
    ...crash(6 * hour, 'c', 'd', 2 * hour, how),
  ];
  expect(trialOwnCrash({ entries })).toEqual(wrong);
});

test('whoever writes has it go on', () => {
  const word = queue(2, { id: 'word', from: 'operator', status: 'waiting' });
  const second = crash(2, 'a', 'b');
  const entries = [...crash(1, 'work', 'a'), ...second.slice(0, 3), word, ...second.slice(3)];
  expect(trialOwnCrash({ entries })).toEqual([]);
  // But not for ever, if that never comes to it, as while its files are missing.
  const more = [...crash(3, 'b', 'c'), ...crash(4, 'c', 'd'), ...crash(5, 'd', 'e')];
  expect(trialOwnCrash({ entries: [...entries, ...more] })).toEqual([loop('e')]);
});

test('"Go on" after the last crash is the wish of the operator', () => {
  const second = crash(2, 'a', 'b');
  const entries = [...crash(1, 'work', 'a'), ...second.slice(0, 4), goesOn(3), ...second.slice(4)];
  expect(trialOwnCrash({ entries })).toEqual([]);
});

test('a steer in the turn on a "carry on" has it go on', () => {
  const steer = queue(2, { id: 'steer', from: 'operator', mode: 'steer' });
  const second = crash(2, 'a', 'b');
  const over = ended(2, { turn: 'a', read: ['a', 'steer'] });
  const now = [...second.slice(0, 1), steer, over, ...second.slice(2)];
  const entries = [...crash(1, 'work', 'a'), ...now];
  expect(trialOwnCrash({ entries })).toEqual([]);
});

test.each([false, true])(
  'three more are right after a turn that also read what was written, only to be known: %s',
  (onlyToKnow) => {
    const word = queue(2, { id: 'word', from: 'operator', onlyToKnow });
    const second = crash(2, 'a', 'b', 2 * hour);
    const over = ended(2, { turn: 'a', read: ['word', 'a'] });
    const entries = [
      ...crash(0, 'work', 'a'),
      ...second.slice(0, 1),
      word,
      over,
      ...second.slice(2),
      ...crash(3 * hour, 'b', 'c', 2 * hour),
      ...crash(6 * hour, 'c', 'd', 2 * hour),
    ];
    expect(trialOwnCrash({ entries })).toEqual([]);
    const fourth = crash(9 * hour, 'd', 'e', 2 * hour);
    expect(trialOwnCrash({ entries: [...entries, ...fourth] })).toEqual([loop('e')]);
  },
);
