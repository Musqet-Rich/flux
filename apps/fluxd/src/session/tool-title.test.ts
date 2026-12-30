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

test("Flux's own tool says what it is for", () => {
  const input = { repo: 'example.com/team/web', description: 'x' };
  expect(toolTitle('mcp__flux__flux_worktree', input)).toBe('Asked for its own worktree');
});

test('a long one is cut, between characters', () => {
  expect(toolTitle('Tool', { command: '😀'.repeat(300) })).toBe('😀'.repeat(200));
});
