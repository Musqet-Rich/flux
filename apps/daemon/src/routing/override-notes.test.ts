import { expect, test } from 'vitest';

import { entryText } from './entry-text.ts';
import { overrideNotes } from './override-notes.ts';

// § 15's note about a session's dropped entries names each one's line, so nothing it was owed is
// lost unread, within the one cap a wake line has.

const { dropped: droppedNote } = overrideNotes;

test('no entries dropped leaves the words alone', () => {
  expect(droppedNote('detached by the operator', [])).toBe('detached by the operator');
});

test('each dropped entry is named by its kind and line', () => {
  const dropped = [
    { kind: 'blocked', text: 'status: s / needs: a key / next: n' },
    { kind: 'done', text: 'status: shipped / needs: none / next: none' },
  ];
  expect(droppedNote('archived by the operator', dropped)).toBe(
    'archived by the operator; 2 undelivered entries about it dropped | blocked: status: s / needs: a key / next: n | done: status: shipped / needs: none / next: none',
  );
});

test('long lines share the cap, so every dropped entry still shows', () => {
  const dropped = ['a', 'b', 'c'].map((c) => ({ kind: 'done', text: c.repeat(600) }));
  const text = droppedNote('archived by the operator', dropped);
  expect(text.length).toBeLessThanOrEqual(entryText.cap);
  expect(text).toMatch(/done: a+… \| done: b+… \| done: c+…$/u);
});

test('a line already escaped is not escaped again', () => {
  const dropped = [{ kind: 'done', text: String.raw`said \[flux] once` }];
  expect(droppedNote('detached by the operator', dropped)).toBe(
    String.raw`detached by the operator; 1 undelivered entry about it dropped | done: said \[flux] once`,
  );
});
