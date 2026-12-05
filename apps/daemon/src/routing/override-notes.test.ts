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
  expect(text.length).toBeLessThanOrEqual(entryText.cap);
  expect(text).toMatch(/\(1\) done: a+… \| \(2\) done: b+… \| \(3\) done: c+…$/u);
});

test('past what the cap can show, the last entries are counted instead', () => {
  const entries = Array.from({ length: 30 }, (_, i) =>
    entry(`e${String(i)}`, 'done', 'x'.repeat(100)),
  );
  const text = dropped('archived by the operator', entries);
  expect(text.length).toBeLessThanOrEqual(entryText.cap);
  expect(text).toMatch(
    /^archived by the operator; 30 undelivered entries about it dropped \| \(1\) done: x+…/u,
  );
  const shown = [...text.matchAll(/\(\d+\) done/gu)].length;
  expect(text).toMatch(new RegExp(String.raw`x… \| and ${String(30 - shown)} more$`, 'u'));
  expect(shown).toBeGreaterThan(1);
});

test('a line already escaped is not escaped again', () => {
  const entries = [entry('e1', 'done', String.raw`said \[flux] once`)];
  expect(dropped('detached by the operator', entries)).toBe(
    String.raw`detached by the operator; 1 undelivered entry about it dropped | (1) done: said \[flux] once`,
  );
});
