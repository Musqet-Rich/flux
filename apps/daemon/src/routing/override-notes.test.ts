import { expect, test } from 'vitest';

import { entryText } from './entry-text.ts';
import { overrideNotes } from './override-notes.ts';

// § 15's note about a session's dropped entries names each one's line, so nothing it was owed goes
// unread, within the one cap an entry's text has.

const { dropped } = overrideNotes;

const entry = (id: string, kind: string, text: string) => ({ id, kind, text });

test('no entries dropped leaves the words alone', () => {
  expect(dropped('detached by the operator', [])).toBe('detached by the operator');
});

test('each dropped entry is numbered and named by its kind and line', () => {
  const entries = [
    entry('e1', 'stopped', 'the reply | a summary'),
    entry('e2', 'done', 'status: shipped / needs: none / next: none'),
  ];
  expect(dropped('archived by the operator', entries)).toBe(
    'archived by the operator; 2 undelivered entries about it dropped | (1) stopped: the reply | a summary | (2) done: status: shipped / needs: none / next: none',
  );
});

test('copies of one entry in several inboxes are named once, and a bare entry is its kind', () => {
  const entries = [entry('e1', 'ask', 'which key?'), entry('e1', 'ask', 'which key?')];
  expect(dropped('detached by the operator', [...entries, entry('e2', 'restarted', '')])).toBe(
    'detached by the operator; 2 undelivered entries about it dropped | (1) ask: which key? | (2) restarted',
  );
});

test('long lines share the cap, so every dropped entry still shows', () => {
  const entries = ['a', 'b', 'c'].map((c) => entry(c, 'done', c.repeat(600)));
  const text = dropped('archived by the operator', entries);
  expect(text.length).toBe(entryText.cap - 2);
  expect(text).toMatch(/\(1\) done: a+… \| \(2\) done: b+… \| \(3\) done: c+…$/u);
});

test('one long entry is cut only as far as the cap needs', () => {
  const text = dropped('archived by the operator', [entry('e1', 'done', 'x'.repeat(600))]);
  expect(text.length).toBe(entryText.cap);
  expect(text.endsWith('x…')).toBe(true);
});

test('a short line gives its slack to a long one', () => {
  const entries = [entry('e1', 'ask', 'which key?'), entry('e2', 'done', 'x'.repeat(600))];
  const text = dropped('archived by the operator', entries);
  expect(text).toContain('| (1) ask: which key? | (2) done: xxx');
  expect(text.length).toBe(entryText.cap);
});

test('many short entries are all named while they fit', () => {
  const entries = Array.from({ length: 20 }, (_, i) => entry(`e${String(i)}`, 'restarted', ''));
  const text = dropped('archived by the operator', entries);
  expect(text.endsWith('| (19) restarted | (20) restarted')).toBe(true);
});

test('past what the cap can show, the last entries are counted instead', () => {
  const x = 'x'.repeat(100);
  const entries = Array.from({ length: 30 }, (_, i) => entry(`e${String(i)}`, 'done', x));
  const text = dropped('archived by the operator', entries);
  expect(text.length).toBeLessThanOrEqual(entryText.cap);
  // Each line kept is cut no shorter than 60 characters, the rest counted.
  const kept = [1, 2, 3, 4, 5, 6, 7, 8].map((at) => `(${String(at)}) done: ${'x'.repeat(51)}…`);
  expect(text).toBe(
    [
      'archived by the operator; 30 undelivered entries about it dropped',
      ...kept,
      'and 22 more',
    ].join(' | '),
  );
});

test('a line already escaped is not escaped again', () => {
  const entries = [entry('e1', 'done', String.raw`said \[flux] once`)];
  expect(dropped('detached by the operator', entries)).toBe(
    String.raw`detached by the operator; 1 undelivered entry about it dropped | (1) done: said \[flux] once`,
  );
});
