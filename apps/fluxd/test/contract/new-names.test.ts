import { expect, test } from 'vitest';

import { newNames } from './new-names.ts';

const known = [
  'AGENT_PROXY_AUTH_TOKEN',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_API',
  'CLAUDE_CODE_USE_VERTEX',
];
const program = (between: string): string =>
  `codeAGENT_PROXY_AUTH_TOKENANTHROPIC_API_KEY${between}CLAUDE_CODE_USE_VERTEXmore`;

test('a name nobody has looked at is told, and a known one is not', () => {
  expect(newNames(program('ANTHROPIC_APICLAUDE_CODE_USE_NEW'), known)).toEqual([
    'CLAUDE_CODE_USE_NEW',
  ]);
  expect(newNames(program('ANTHROPIC_API'), known)).toEqual([]);
});

test('a program without the list is not one with nothing new', () => {
  expect(newNames('code', known)).toBeUndefined();
});
