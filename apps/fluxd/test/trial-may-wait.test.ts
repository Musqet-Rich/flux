import type { KnownEntry } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialMayWait } from './trial-may-wait.ts';
import { type Tried, waysOf } from './trial-ways.ts';

const { queue, report, setting, stops } = madeEntries;

const names = (count: number, name: string): string[] =>
  Array.from({ length: count }, (_, at) => `${name}-${String(at + 10)}`);
const shown = (ids: readonly string[]): string => ids.map((id) => `Report ${id}`).join('\n');
const but = (one: KnownEntry, so: object): KnownEntry =>
  ({ ...one, body: { ...one.body, ...so } }) as KnownEntry;
const reports = (ids: readonly string[]): KnownEntry[] => ids.map((id) => report(1, 'builder', id));
const wake = (time: number, id: string, session = 'one'): KnownEntry => ({
  ...queue(time, { id, what: 'wake' }),
  session,
});
const directs = (time: number, value: string): KnownEntry =>
  setting(time, { name: 'director', value });

const [a, b] = [names(20, 'a'), names(20, 'b')];
const old = report(2, 'builder', 'old');
const first = queue(3, { id: 'first', from: 'session:boss' });
const more = '\n9 more wait for you';
const full = shown(a) + more;
const team = [...reports(a), ...reports(b), old];
const inTwo = { first: full, second: shown(b), third: shown(['old']) };

// Whether the report "old" may be missing from the first message. The agents read all that has a text here.
const mayWait = (entries: readonly KnownEntry[], texts: Record<string, string>): boolean => {
  const tried = {
    entries,
    read: Object.keys(texts),
    texts: new Map(Object.entries(texts)),
  } as unknown as Tried;
  const ways = waysOf(tried);
  const message = ways.find(({ id }) => id === 'first');
  return message !== undefined && trialMayWait(tried, ways, message, message.at)('old');
};

test('it may come in the next wake if 20 others are in a message that says how many wait', () => {
  const log = [...reports(a), old, first, wake(4, 'second')];
  const second = shown(['old']);
  expect(mayWait(log, { first: full, second })).toBe(true);
  expect(mayWait(log, { first: `${shown(a)}\n1 more waits for you`, second })).toBe(true);
  expect(mayWait(log, { first: shown(a), second })).toBe(false);
  expect(mayWait(log, { first: `${shown(a)}\n0 more wait for you`, second })).toBe(false);
  expect(mayWait(log, { first: shown(a.slice(1)) + more, second })).toBe(false);
});

test('it may come in a later one if each wake before that is full', () => {
  const log = [...team, first, wake(4, 'second'), wake(5, 'third')];
  expect(mayWait(log, inTwo)).toBe(true);
  expect(mayWait(log, { ...inTwo, second: shown(b.slice(1)) })).toBe(false);
  // What it brings once more is not new in it.
  expect(mayWait(log, { ...inTwo, second: shown([...b.slice(1), ...a]) })).toBe(false);
});

test('one that is lost may not be missing, however many wait', () => {
  const log = [...team, first, wake(4, 'second'), wake(5, 'third')];
  expect(mayWait(log, { ...inTwo, third: '' })).toBe(false);
  expect(mayWait(log, { ...inTwo, second: shown(b) + more, third: shown(names(20, 'c')) })).toBe(
    false,
  );
  expect(mayWait([...team, first], { first: full })).toBe(false);
});

test('only wakes count, and only those that were read, and came after that message', () => {
  const early = [...team, wake(2, 'early'), first, wake(4, 'second'), wake(5, 'third')];
  expect(mayWait(early, { ...inTwo, early: 'nothing new' })).toBe(true);
  const unread = [...team, first, wake(4, 'lost'), wake(5, 'second'), wake(6, 'third')];
  expect(mayWait(unread, inTwo)).toBe(true);
  const { first: whole, second } = inTwo;
  expect(mayWait(unread, { first: whole, second })).toBe(false);
  const order = queue(5, { id: 'third', from: 'session:boss' });
  expect(mayWait([...team, first, wake(4, 'second'), order], inTwo)).toBe(false);
});

test.each([
  { kind: 'question' },
  { kind: 'blocked' },
  { needs: 'manager' },
  { needs: 'operator' },
] as const)('one that needs somebody never waits: %o', (so) => {
  const log = [...reports(a), but(old, so), first, wake(4, 'second')];
  expect(mayWait(log, { first: full, second: shown(['old']) })).toBe(false);
});

test('those that need somebody, or that somebody had before, are not among the 20', () => {
  const [one = old, ...rest] = reports(a);
  const after = [old, first, wake(4, 'second')];
  const texts = { first: full, second: shown(['old']) };
  expect(mayWait([but(one, { needs: 'manager' }), ...rest, ...after], texts)).toBe(false);
  const had = queue(1, { id: 'had', what: 'wake', reports: [{ id: 'a-10' }] });
  expect(mayWait([one, ...rest, had, ...after], texts)).toBe(false);
  // It came back unread, so that one is new again.
  const back = but(had, { status: 'removed' });
  expect(mayWait([one, ...rest, had, back, ...after], texts)).toBe(true);
});

test('the oldest come first, and those that wake nobody last', () => {
  const second = shown(['old']);
  const texts = { first: full, second };
  const after = [first, wake(4, 'second')];
  expect(mayWait([...reports(a.slice(1)), old, ...reports(['a-10']), ...after], texts)).toBe(false);
  const informs = but(old, { kind: 'progress' });
  const late = reports(a.slice(1));
  expect(mayWait([informs, ...reports(a), ...after], texts)).toBe(true);
  const stopped = stops(2, 'builder', 'app');
  expect(mayWait([old, stopped, ...reports(a), ...after], texts)).toBe(true);
  const newer = but(report(2, 'builder', 'a-10'), { kind: 'progress' });
  expect(mayWait([informs, newer, ...late, ...after], texts)).toBe(false);
});

test('of a Director it may come to the next one, of a Lead only to itself', () => {
  const rest = [first, wake(4, 'second'), directs(5, 'next'), wake(6, 'third', 'next')];
  expect(mayWait([directs(0, 'one'), ...team, ...rest], inTwo)).toBe(true);
  expect(mayWait([directs(0, 'boss'), ...team, ...rest], inTwo)).toBe(false);
  const other = [first, wake(4, 'second'), wake(6, 'third', 'next')];
  expect(mayWait([directs(0, 'one'), ...team, ...other], inTwo)).toBe(false);
  const former = [first, directs(4, 'next'), wake(5, 'second', 'next'), wake(6, 'third')];
  expect(mayWait([directs(0, 'one'), ...team, ...former], inTwo)).toBe(false);
});
