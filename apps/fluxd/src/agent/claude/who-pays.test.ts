import { expect, test } from 'vitest';

import type { SignInFound } from '../agent.ts';
import { whoPays } from './who-pays.ts';

const from = 'environment';
const subscription = { signedIn: true, account: { pays: 'subscription' } } as const;
const address = { kind: 'address', name: 'A', from, origin: 'https://a.example', hasPath: false };
const headers = { kind: 'headers', name: 'ANTHROPIC_CUSTOM_HEADERS', from };
const plain = { ...headers, carriesSignIn: false };
const signsIn = { ...headers, carriesSignIn: true };
const cloud = { kind: 'cloud', name: 'CLAUDE_CODE_USE_VERTEX', from };
const project = { kind: 'other', name: 'ANTHROPIC_VERTEX_PROJECT_ID', from };
const key = { kind: 'key', name: 'ANTHROPIC_API_KEY', from };
const helper = { kind: 'key', name: 'apiKeyHelper', from };
const token = { kind: 'key', name: 'ANTHROPIC_AUTH_TOKEN', from };

test.each([
  [[], 'subscription'],
  [[address, plain], 'subscription'],
  [[key], 'api'],
  [[helper, address], 'api'],
  [[token], 'unknown'],
  [[key, token], 'unknown'],
  [[key, signsIn], 'unknown'],
  [[project], 'unknown'],
  [[key, project, signsIn, cloud], 'cloud'],
])('with %j found it is %s', (others, pays) => {
  expect(whoPays(others as SignInFound['others'], subscription)).toBe(pays);
});

test('without anything found it is the account, if there is one', () => {
  expect(whoPays([], { signedIn: true, account: { pays: 'api' } })).toBe('api');
  expect(whoPays([], { signedIn: false })).toBe('nobody');
  expect(whoPays([], { signedIn: true })).toBe('unknown');
});
