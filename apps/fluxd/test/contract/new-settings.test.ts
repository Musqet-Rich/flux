import { expect, test } from 'vitest';

import { newSettings } from './new-settings.ts';

const known = ['apiKeyHelper', 'forceLoginMethod', 'policyHelper'];
const program = (list: string, more = ''): string =>
  `code the keys taken from the highest source only: ${list} and the policyHelper configuration ${more}`;

test('a setting nobody has looked at is told, and a known one is not', () => {
  expect(newSettings(program('the pins forceLoginMethod, apiKeyHelper'), known)).toEqual([]);
  expect(newSettings(program('the pins forceLoginMethod, forceLoginNew'), known)).toEqual([
    'forceLoginNew',
  ]);
});

test('one that names a command is told wherever it is, also when run together', () => {
  const more = 'somethingapiKeyHelper "newHeadersHelper" awsCredentialExports';
  expect(newSettings(program('apiKeyHelper', more), known)).toEqual(['newHeadersHelper']);
});

test('a program without the list is not one with nothing new', () => {
  expect(newSettings('apiKeyHelper', known)).toBeUndefined();
});
