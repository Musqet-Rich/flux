import { expect, test } from 'vitest';

import type { PayingSignIn } from '../agent.ts';
import { agreedSource } from './agreed-source.ts';

const all = ['none', '/login managed key', 'ANTHROPIC_API_KEY', 'apiKeyHelper', 'new', undefined];
const fitting = (pays?: PayingSignIn): readonly unknown[] =>
  all.filter((source) => agreedSource({ ...(pays && { pays }), beside: [] })(source));
const key = (name: string): PayingSignIn => ({ kind: 'key', name, from: 'repo' });

test('with nothing agreed to only an account fits', () => {
  expect(fitting()).toEqual(['none', '/login managed key']);
});

test('a key or helper agreed to has to be the one that is used', () => {
  expect(fitting(key('ANTHROPIC_API_KEY'))).toEqual(['ANTHROPIC_API_KEY']);
  expect(fitting(key('apiKeyHelper'))).toEqual(['apiKeyHelper']);
});

test('Claude does not name a token or a cloud, but it would name a key', () => {
  const others = ['none', '/login managed key'];
  expect(fitting(key('ANTHROPIC_AUTH_TOKEN'))).toEqual(others);
  expect(fitting({ ...key('CLAUDE_CODE_USE_VERTEX'), kind: 'cloud' })).toEqual(others);
});

test.each(['policyHelper', 'policyHelpers'])('with %s agreed to, any it names fits', (name) => {
  const beside = [{ kind: 'other', name, from: 'managed' } as const];
  expect(all.filter(agreedSource({ beside }))).toEqual(all.slice(0, -1));
});
