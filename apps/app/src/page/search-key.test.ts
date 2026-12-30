import { expect, test } from 'vitest';

import { searchKey } from './search-key.ts';

const key = {
  key: 'k',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  isComposing: false,
  repeat: false,
};

test('it is Cmd K on a Mac, where Ctrl K is for the text, and Ctrl K elsewhere', () => {
  const [cmd, ctrl] = [
    { ...key, metaKey: true },
    { ...key, ctrlKey: true },
  ];
  expect([searchKey.is(cmd, 'MacIntel'), searchKey.is(ctrl, 'MacIntel')]).toEqual([true, false]);
  expect([searchKey.is(cmd, 'Win32'), searchKey.is(ctrl, 'Win32')]).toEqual([false, true]);
  expect(searchKey.is({ ...ctrl, key: 'K' }, 'Linux x86_64')).toBe(true);
  expect([searchKey.name('MacIntel'), searchKey.name('Win32')]).toEqual(['⌘K', 'Ctrl K']);
});

test('no other key is it', () => {
  const ctrl = { ...key, ctrlKey: true };
  for (const more of [{ key: 'j' }, { shiftKey: true }, { altKey: true }, { repeat: true }]) {
    expect(searchKey.is({ ...ctrl, ...more }, 'Win32')).toBe(false);
  }
  expect(searchKey.is(key, 'Win32')).toBe(false);
});
