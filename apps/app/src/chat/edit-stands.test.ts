import type { Message } from '@flux/protocol';
import { expect, test } from 'vitest';

import { editStands } from './edit-stands.ts';

const noteOf = (message: Message, text = 'Mine'): string =>
  editStands(
    { session: 's', id: 'm1', seen: { text: 'First' }, text, state: 'open' },
    { id: 'm1', from: 'operator', mode: 'queue', status: 'waiting', message },
    [],
  ).note;

test('what a message says now is quoted, and no more than its beginning', () => {
  expect(noteOf({ text: 'a'.repeat(200) })).toContain(`now says: “${'a'.repeat(200)}” Save`);
  expect(noteOf({ text: 'a'.repeat(201) })).toContain(`now says: “${'a'.repeat(200)}…” Save`);
  // No letter is cut in two.
  expect(noteOf({ text: '🙂'.repeat(201) })).toContain(`“${'🙂'.repeat(200)}…”`);
});

test('of one that came only in part it never seems that this is all', () => {
  const cut = { text: 'The first words ', whole: 'text-text-text-text-01' };
  expect(noteOf(cut)).toContain('now says: “The first words…” Save');
  expect(noteOf(cut, cut.text)).toContain('“The first words…”');
});

test('whoever makes a command of a message that answers another hears that the quote goes', () => {
  const reply = {
    entry: { log: 'box-box-box-box-box-01.run1', seq: 7 },
    from: 'agent',
    text: 'Done',
  };
  const goes = 'This is a command, so the quote goes once you save.';
  expect(noteOf({ text: 'First', reply }, '/compact')).toContain(goes);
  expect(noteOf({ text: 'Theirs', reply }, '/compact')).toContain(goes);
  expect(noteOf({ text: 'First', reply })).not.toContain(goes);
  expect(noteOf({ text: 'First' }, '/compact')).not.toContain(goes);
});
