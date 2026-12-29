import { expect, test } from 'vitest';

import { madeEntries, said } from '../../test/made-entries.ts';
import { chatItems } from './chat-items.ts';
import { openChoices } from './open-choices.ts';

const ended = (more: object): [string, unknown] => [
  'turn.ended',
  { turn: 't1', how: 'finished', read: [], ...more },
];

const offer = (...options: string[]): [string, unknown] => ['choices', { turn: 't1', options }];

const lines = (...all: [string, unknown][]): unknown[] =>
  chatItems(madeEntries(...all)).map((item) => (item.kind === 'line' ? item.text : item.kind));

test('shows what was said, by whom, in the order of the box', () => {
  const attachments = [{ id: 'a1', name: 'plan.md', size: 3 }];
  const items = chatItems(
    madeEntries(
      said('m1', { attachments }),
      ['msg.agent', { turn: 't1', text: 'cut', whole: 'long-1' }],
      said('m2', { from: 'flux' }),
      said('m3', { from: 'session:box-box-box-box-box-01-two' }),
    ),
  );
  expect(items).toMatchObject([
    { kind: 'said', id: 'm1', from: 'operator', words: { text: 'text of m1' }, files: attachments },
    { kind: 'answer', words: { text: 'cut', whole: 'long-1' } },
    { kind: 'said', from: 'flux', files: [] },
    { kind: 'said', from: 'session' },
  ]);
  expect(new Set(items.map(({ key }) => key)).size).toBe(4);
});

test('says how a turn ended, and never a 0 for what is not known', () => {
  expect(
    lines(
      ended({}),
      ended({ tools: 0, files: null }),
      ended({ tools: 1, files: 2 }),
      ended({ how: 'stopped', tools: 3 }),
      ended({ how: 'cut' }),
      ended({ how: 'failed', reason: 'overloaded' }),
      ended({ how: 'failed' }),
      ended({ how: 'out', reason: 'service' }),
      ended({ how: 'out' }),
    ),
  ).toEqual([
    'This turn used 1 tool and changed 2 files',
    'Stopped. This turn used 3 tools',
    'Its work was cut off',
    'This turn failed (overloaded)',
    'This turn failed',
    'The service could not be reached',
    'No account could be used',
  ]);
  const [failed] = chatItems(madeEntries(ended({ how: 'failed' })));
  expect(failed).toMatchObject({ isBad: true });
});

test('one of an unknown kind says so, one that makes no sense is left out, and the rest stays', () => {
  const report = { id: 'r1', kind: 'question', needs: 'operator', status: 'Which one?' };
  expect(
    lines(
      ['from.later', { x: 1 }],
      ['msg.agent', { text: 5 }],
      ['note', { text: 'Moved.' }],
      ['visual', { page: '<b>x</b>', text: 'A chart' }],
      ['report', report],
      ['choices', { turn: 't1', options: ['a'] }],
      ['msg.agent', { turn: 't1', text: 'here' }],
    ),
  ).toEqual([
    'Something newer happened here. Reload this page, or update Flux on your box.',
    'Moved.',
    'A chart',
    'Reported a question: Which one?',
    'answer',
  ]);
});

test('what is shown of an entry is the same object each time, so that it is drawn once', () => {
  const entries = madeEntries(said('m1'), said('m2'));
  const [first] = chatItems(entries);
  expect(chatItems([...entries, ...madeEntries(said('m3'))])[0]).toBe(first);
});

test('offers the last answers of the agent until a later message is there', () => {
  const answer: [string, unknown] = ['msg.agent', { turn: 't1', text: 'Which?' }];
  expect(openChoices(madeEntries(said('m1'), offer('a'), offer('b', 'c'), answer))).toEqual([
    'b',
    'c',
  ]);
  expect(openChoices(madeEntries(offer('a'), said('m1'), ['from.later', {}]))).toEqual([]);
  expect(openChoices([])).toEqual([]);
});

test('a message that the agent may not have read is marked, also if that comes later', () => {
  const all = madeEntries(said('m1'), ended({ how: 'cut', unsure: ['m1'] }), said('m2'));
  const [before] = chatItems(all.slice(0, 1));
  expect(before).toMatchObject({ isUnsure: false });
  const [first, , last] = chatItems(all);
  expect([first, last]).toMatchObject([{ isUnsure: true }, { isUnsure: false }]);
  // The same thing for as long as nothing changes, or a long chat is drawn anew each time.
  expect(chatItems(all)[0]).toBe(first);
});

test('a message that was given again is shown once, where it was given last', () => {
  const items = chatItems(
    madeEntries(said('m1'), said('m2'), ended({ how: 'stopped' }), said('m2'), said('m3')),
  );
  expect(items).toMatchObject([
    { kind: 'said', id: 'm1' },
    { kind: 'line', text: 'Stopped' },
    { kind: 'said', id: 'm2' },
    { kind: 'said', id: 'm3' },
  ]);
});
