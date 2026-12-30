import { expect, test } from 'vitest';

import { instructionsDraft } from './instructions-draft.ts';
import type { InstructionsInSight } from './instructions-in-sight.ts';
import { instructionsInSight } from './instructions-in-sight.ts';
import type { SettingChange } from './setting-changes.ts';

const draft = (): {
  type: (text: string, now: string | null) => void;
  sent: (saved: string | null, now: string | null) => void;
  drop: () => void;
  sees: (value: string | null, change?: SettingChange) => InstructionsInSight;
} => {
  const { kept, ...rest } = instructionsDraft();
  return { ...rest, sees: (value, change) => instructionsInSight(kept.now(), { value, change }) };
};
const failed = (code: string): SettingChange => ({ is: 'failed', code });

test('without a text of its own it follows what is in force', () => {
  const { sees } = draft();
  expect(sees(null)).toMatchObject({ text: '', isUnsaved: false, theirs: undefined });
  expect(sees('Be brief')).toMatchObject({ text: 'Be brief', isUnsaved: false, theirs: undefined });
});

test('what someone else saves while it is written is told, and the text stays', () => {
  const { type, sees, drop } = draft();
  type('Mi', 'Old');
  expect(sees('Old')).toMatchObject({ isUnsaved: true, theirs: undefined });
  // What is typed on is still over the text that it was begun with.
  type('Mine', 'Theirs');
  expect(sees('Theirs')).toMatchObject({ text: 'Mine', theirs: { text: 'Theirs' } });
  expect(sees(null).theirs).toEqual({ text: null });
  expect(sees('Mine').theirs).toBeUndefined();
  drop();
  expect(sees('Theirs')).toMatchObject({ text: 'Theirs', theirs: undefined });
});

test('one that was saved and then changed by someone else is told as well', () => {
  const { type, sent, sees } = draft();
  type('Mine', 'Old');
  sent('Mine', 'Old');
  expect(sees('Mine', { is: 'saved', value: 'Mine', stamp: 5 })).toMatchObject({
    isUnsaved: false,
    theirs: undefined,
  });
  type('Mine too', 'Mine');
  expect(sees('Mine').theirs).toBeUndefined();
  expect(sees('Theirs')).toMatchObject({ text: 'Mine too', theirs: { text: 'Theirs' } });
});

test('one that could not be saved is only told of another text if there is one', () => {
  const { type, sent, sees } = draft();
  type('Mine', 'Old');
  sent('Mine', 'Old');
  // Refused, and the newer text is still on its way.
  expect(sees('Old', failed('newer'))).toMatchObject({ isUnsaved: true, theirs: undefined });
  expect(sees('Theirs', failed('newer')).theirs).toEqual({ text: 'Theirs' });
  expect(sees('Old', failed('storage')).theirs).toBeUndefined();
});

test('spaces only are no instructions, and a text can be too long', () => {
  const { type, sees } = draft();
  type(' \n ', 'Old');
  expect(sees('Old')).toMatchObject({ meant: null, isUnsaved: true });
  expect(sees(null).isUnsaved).toBe(false);
  type('x'.repeat(65_536), 'Old');
  expect(sees('Old').tooMany).toBe(0);
  type('x'.repeat(65_538), 'Old');
  expect(sees('Old').tooMany).toBe(2);
});
