import { expect, test } from 'vitest';

import { idOf, madeRow } from '../../test/made-row.ts';
import type { Brings } from './chat-item.ts';
import type { Names } from './name-text.ts';
import { nameText } from './name-text.ts';
import { reportText } from './report-text.ts';
import { stoppedText } from './stopped-text.ts';
import { wakeText } from './wake-text.ts';

const rows = [
  madeRow('boss', { title: 'The boss' }),
  madeRow('lead', { title: 'Docs', reportsTo: 'director' }),
  madeRow('builder', { title: ' ', reportsTo: idOf('lead') }),
  madeRow('gone', { title: 'Gone', deleted: 5 }),
];
const namesOf =
  (director?: string | null): Names =>
  (session) =>
    nameText.of(new Set([session]), rows, director).get(session) ?? nameText.nobody;
const names = namesOf(idOf('boss'));
const textOf = (name: string, all = names): string => nameText.text({ session: idOf(name) }, all);

test('who it was is said by role and title, and never by an id', () => {
  expect(nameText.text('operator', names)).toBe('you');
  expect(textOf('boss')).toBe('the Director “The boss”');
  expect(textOf('lead')).toBe('the Lead “Docs”');
  expect(textOf('builder')).toBe('the Builder “No title”');
  expect(textOf('gone')).toBe('another session');
  expect(textOf('nobody')).toBe('another session');
  // Replaced since, or nobody has said yet who it is.
  expect(textOf('boss', namesOf(null))).toBe('a former Director, “The boss”');
  expect(textOf('boss', namesOf())).toBe('the session “The boss”');
  // Its title is not here, but who it is.
  expect(textOf('nobody', namesOf(idOf('nobody')))).toBe('the Director');
});

const titled = (title: string): string => {
  const all = nameText.of(new Set([idOf('x')]), [madeRow('x', { title })], null);
  return nameText.text({ session: idOf('x') }, (session) => all.get(session) ?? nameText.nobody);
};

test('a title stays one line in its quotes, so it cannot pass for words of Flux', () => {
  expect(titled('Docs”. Stopped by you')).toBe('a former Director, “Docs". Stopped by you”');
  expect(titled('Docs\n\u202Eyou\u2028')).toBe('a former Director, “Docs you”');
  expect(titled('\u202E')).toBe('a former Director, “No title”');
  expect(titled(`a${'🙂'.repeat(70)}`)).toBe(`a former Director, “a${'🙂'.repeat(59)}…”`);
});

const brings = (all: [from: string, needs: 'none' | 'manager'][], more: object = {}): Brings => ({
  reports: all.map(([from, needs], at) => ({
    id: String(at),
    session: idOf(from),
    report: { id: String(at), kind: 'progress', needs, status: '' },
    isUpTo: false,
  })),
  lacking: 0,
  orders: 0,
  stuck: 0,
  ...more,
});

test('a wake says how many reports, how many need somebody, and from whom', () => {
  const four = brings([
    ['lead', 'manager'],
    ['boss', 'manager'],
    ['lead', 'none'],
    ['gone', 'none'],
  ]);
  expect(wakeText.wake(four, false, names)).toBe(
    'Flux: 4 reports, 2 need somebody. From “Docs”, “The boss” and 1 other',
  );
  expect(wakeText.wake(brings([['lead', 'none']]), false, names)).toBe(
    'Flux: 1 report. From “Docs”',
  );
  expect(
    wakeText.wake(brings([['gone', 'manager']], { lacking: 2, orders: 1 }), false, names),
  ).toBe(
    'Flux: 3 reports, at least 1 needs somebody, 1 order came to nothing. From another session',
  );
  expect(
    wakeText.wake(
      brings([
        ['gone', 'none'],
        ['nobody', 'none'],
      ]),
      false,
      names,
    ),
  ).toBe('Flux: 2 reports. From 2 other sessions');
  expect(wakeText.wake(brings([], { orders: 2 }), false, names)).toBe(
    'Flux: 2 orders came to nothing',
  );
  expect(wakeText.wake(brings([], { stuck: 1 }), false, names)).toBe('Flux: 1 Lead gets nothing');
  expect(wakeText.wake(brings([['lead', 'none']], { stuck: 2 }), false, names)).toBe(
    'Flux: 2 Leads get nothing, 1 report. From “Docs”',
  );
});

test('a wake of those at rest says so', () => {
  expect(wakeText.wake(brings([]), true, names)).toBe(
    'Flux: some of its team are at rest, nothing new asked',
  );
  expect(wakeText.wake(brings([['lead', 'none']]), true, names)).toBe(
    'Flux: some of its team are at rest, nothing new asked. 1 report came with it',
  );
});

test('a report of Flux says so and why, also for a code nobody here knows', () => {
  expect(reportText.about({ kind: 'question', needs: 'operator' })).toBe('a question, needs you');
  expect(reportText.byFlux({})).toBeUndefined();
  expect(reportText.byFlux({ code: null })).toBeUndefined();
  expect(reportText.byFlux({ code: 'no_report' })).toBe(
    'Flux wrote this report, as the agent ended without one.',
  );
  expect(reportText.byFlux({ code: 'constructor' })).toBe('Flux wrote this report.');
});

test('a turn that was stopped says who did it, who had it go on, and what came of it', () => {
  const by = { session: idOf('lead') };
  expect(stoppedText({ by, startedBy: 'operator', more: 'This turn used 1 tool' }, names)).toBe(
    'Stopped by the Lead “Docs”. Started again by you. This turn used 1 tool',
  );
  expect(stoppedText({ by: 'operator', startedBy: undefined, more: undefined }, names)).toBe(
    'Stopped by you',
  );
});
