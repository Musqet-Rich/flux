import { expect, test } from 'vitest';

import { contextMark } from './context-mark.ts';

test('amber above high and red above red, with the size; nothing for ok, unknown or absent', () => {
  expect(contextMark(312_400, 'red')).toEqual({
    level: 'red',
    text: '312k',
    label: 'Context 312k tokens, red',
  });
  expect(contextMark(151_000, 'high')).toEqual({
    level: 'high',
    text: '151k',
    label: 'Context 151k tokens, amber',
  });
  expect(contextMark(undefined, 'high')).toEqual({
    level: 'high',
    text: '',
    label: 'Context amber',
  });
  expect(contextMark(800, 'red')?.text).toBe('800');
  expect(contextMark(40_000, 'ok')).toBeNull();
  expect(contextMark(40_000, 'purple')).toBeNull();
  const before: { contextTokens?: number; contextLevel?: string } = {};
  expect(contextMark(before.contextTokens, before.contextLevel)).toBeNull();
});
