import { expect, test } from 'vitest';

import { box } from '../../test/hand-line.ts';
import { besideOf, madeCommand, madeReport } from '../../test/made-beside.ts';
import { madeEntries, said } from '../../test/made-entries.ts';
import type { ChatItem } from './chat-item.ts';
import { chatItems } from './chat-items.ts';

const flux = { from: 'flux' };
const lead = { from: `session:${box}-lead` };

const queued = (id: string, more: object): [string, unknown] => [
  'queue',
  { id, mode: 'queue', status: 'given', message: null, ...more },
];
const named = (...ids: string[]): object[] => ids.map((id) => ({ id }));

const wakeOf = (names: string[], held: string[], more: object = {}): ChatItem | undefined =>
  chatItems(
    madeEntries(
      queued('m1', { ...flux, what: 'wake', reports: named(...names), ...more }),
      said('m1', flux),
    ),
    besideOf(held),
  ).at(0);

test('a wake has the reports that it names, and says how many are not here', () => {
  const held = [madeReport('r1'), madeReport('r2', { needs: 'operator' }), madeReport('r9')];
  expect(wakeOf(['r2', 'r1', 'r3'], held, { orders: named('o1') })).toMatchObject({
    kind: 'wake',
    words: { text: 'text of m1' },
    brings: {
      reports: [
        { id: 'r2', session: `${box}-two`, report: { needs: 'operator' }, isUpTo: false },
        { id: 'r1' },
      ],
      lacking: 1,
      orders: 1,
    },
    isAtRest: false,
  });
});

const quiet = { kind: 'progress', needs: 'none' };

test.each([
  ['names nothing', [], [], {}, true],
  ['only informs', ['r1'], [madeReport('r1', quiet)], {}, true],
  ['a report that wakes', ['r1'], [madeReport('r1', { needs: 'none' })], {}, false],
  [
    'one that needs somebody',
    ['r1'],
    [madeReport('r1', { ...quiet, needs: 'manager' })],
    {},
    false,
  ],
  ['one that is not here', ['r1'], [], {}, false],
  ['an order that came to nothing', [], [], { orders: named('o1') }, false],
  ['a Lead that gets nothing', [], [], { stuck: [{ id: `${box}-lead` }] }, false],
])('a wake at rest asks nothing new: %s', (_name, names, held, more, isAtRest) => {
  expect(wakeOf(names, held, more)).toMatchObject({ kind: 'wake', isAtRest });
});

const shownOf = (more: object): unknown =>
  chatItems(madeEntries(queued('m1', { ...flux, ...more }), said('m1', flux))).at(0);

test('what else Flux says is a short row, and one of a later kind a message', () => {
  expect(shownOf({ what: 'carry_on' })).toMatchObject({ kind: 'flux', what: 'carry_on' });
  expect(shownOf({ what: 'worktree' })).toMatchObject({ kind: 'flux', what: 'worktree' });
  expect(shownOf({ what: 'pull_request' })).toMatchObject({ kind: 'flux', what: 'pull_request' });
  expect(shownOf({ what: 'update' })).toMatchObject({ kind: 'flux', what: 'update' });
  // From before Flux said what it is.
  expect(shownOf({})).toMatchObject({ kind: 'flux', what: 'work' });
  expect(shownOf({ what: 'from_later' })).toMatchObject({ kind: 'said', from: 'flux' });
});

test('reports that a manager read by itself show nothing', () => {
  const read = queued('m1', { ...flux, what: 'reports_read', reports: named('r1') });
  expect(chatItems(madeEntries(read), besideOf([madeReport('r1')]))).toEqual([]);
});

test('an order says who gave it, whether it is only to be known, and what came with it', () => {
  const entries = madeEntries(
    queued('m1', { ...lead, onlyToKnow: true }),
    said('m1', lead),
    queued('m2', { ...lead, reports: named('r1') }),
    said('m2', lead),
  );
  expect(chatItems(entries, besideOf([madeReport('r1')]))).toMatchObject([
    { kind: 'said', from: { session: `${box}-lead` }, isToKnow: true, brings: undefined },
    { kind: 'said', isToKnow: false, brings: { reports: [{ id: 'r1' }], lacking: 0 } },
  ]);
});

const report = (status: string, turn = 't1'): [string, unknown] => [
  'report',
  { id: 'r1', turn, kind: 'done', needs: 'manager', status },
];
const isSaid = (...all: [string, unknown][]): unknown =>
  chatItems(madeEntries(...all)).find(({ kind }) => kind === 'report');

test('a report whose words are those of the last answer does not say them twice', () => {
  const answer: [string, unknown] = ['msg.agent', { turn: 't1', text: 'All done. ' }];
  const later: [string, unknown] = ['msg.agent', { turn: 't1', text: 'Bye.' }];
  expect(isSaid(answer, report('All done.'))).toMatchObject({ isSaid: true });
  expect(isSaid(answer, later, report('All done.'))).toMatchObject({ isSaid: false });
  expect(isSaid(answer, report('All done.', 't2'))).toMatchObject({ isSaid: false });
  expect(isSaid(report('All done.'))).toMatchObject({ isSaid: false });
});

test('a turn that was stopped says by whom, if that is known', () => {
  const entries = madeEntries(['turn.ended', { turn: 't1', how: 'stopped', read: [], tools: 2 }]);
  expect(chatItems(entries)).toMatchObject([
    { kind: 'line', text: 'Stopped. This turn used 2 tools' },
  ]);
  const command = { id: 'c1', to: `${box}-one`, name: 'session.stop', args: { turn: 't1' } };
  const body = { ...command, by: `app:${box}`, until: 9 };
  const text = madeCommand('command', 1, body);
  expect(chatItems(entries, besideOf([text]))).toMatchObject([
    { kind: 'stopped', by: 'operator', startedBy: undefined, more: 'This turn used 2 tools' },
  ]);
});

test('a row is the same thing until something of it is another, and then a new one', () => {
  const entries = madeEntries(
    queued('m1', { ...flux, what: 'wake', reports: named('r1') }),
    said('m1', flux),
    said('m2'),
  );
  const [wake, message] = chatItems(entries);
  const beside = besideOf([madeReport('r1')]);
  const [fuller, same] = chatItems(entries, beside);
  expect(fuller).not.toBe(wake);
  expect(same).toBe(message);
  expect(chatItems([...entries, ...madeEntries(said('m3'))], beside)[0]).toBe(fuller);
});
