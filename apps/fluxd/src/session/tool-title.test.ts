import { expect, test } from 'vitest';

import { toolTitle } from './tool-title.ts';

test.each([
  [{ command: 'ls -l\necho done', description: 'List' }, 'ls -l'],
  [{ file_path: '/a/b.ts', old_string: 'x' }, '/a/b.ts'],
  [{ command: ' ', description: 'List' }, 'List'],
  [{ count: 3 }, 'Tool'],
  [undefined, 'Tool'],
  ['text', 'Tool'],
])('what a tool does in one line: %j', (input, title) => {
  expect(toolTitle('Tool', input)).toBe(title);
});

test('a long one is cut, between characters', () => {
  expect(toolTitle('Tool', { command: '😀'.repeat(300) })).toBe('😀'.repeat(200));
});
