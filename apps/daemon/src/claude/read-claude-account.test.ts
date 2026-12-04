import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { readClaudeAccount } from './read-claude-account.ts';

// A throwaway home with Claude Code's config files written by hand, never a copy of a real one.

let home = '';
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'flux-account-'));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

const fakeEmail = 'someone@example.com';
const placeholderValue = 'placeholder';

const config = (email: string, org?: string): string =>
  JSON.stringify({
    oauthAccount: {
      accountUuid: 'u1',
      emailAddress: email,
      ...(org === undefined ? {} : { organizationName: org }),
    },
    // Fields beside the account that must never come back.
    userID: 'other',
    primaryApiKey: placeholderValue,
  });

const write = (dir: string, name: string, body: string): void => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), body);
};

test('reads the email and organisation from ~/.claude.json, and nothing else', () => {
  write(home, '.claude.json', config(fakeEmail, 'Example Org'));
  expect(readClaudeAccount({}, home)).toEqual({
    kind: 'oauth',
    email: fakeEmail,
    org: 'Example Org',
  });
});

test('an account with no organisation name has no org', () => {
  write(home, '.claude.json', config(fakeEmail, ''));
  expect(readClaudeAccount({}, home)).toEqual({ kind: 'oauth', email: fakeEmail });
});

test('with CLAUDE_CONFIG_DIR set, its .claude.json is read and the home one ignored', () => {
  write(home, '.claude.json', config('home@example.com'));
  const dir = join(home, 'alt');
  write(dir, '.claude.json', config(fakeEmail));
  expect(readClaudeAccount({ CLAUDE_CONFIG_DIR: dir }, home)).toEqual({
    kind: 'oauth',
    email: fakeEmail,
  });
});

test('a legacy .config.json in the config home wins, as Claude Code reads it first', () => {
  write(home, '.claude.json', config('new@example.com'));
  write(join(home, '.claude'), '.config.json', config(fakeEmail));
  expect(readClaudeAccount({ CLAUDE_CONFIG_DIR: '' }, home)?.email).toBe(fakeEmail);
});

test('an empty legacy .config.json is passed over', () => {
  write(home, '.claude.json', config(fakeEmail));
  write(join(home, '.claude'), '.config.json', '');
  expect(readClaudeAccount({}, home)?.email).toBe(fakeEmail);
});

test.each([
  ['ANTHROPIC_API_KEY', { kind: 'api_key' }],
  ['ANTHROPIC_AUTH_TOKEN', { kind: 'api_key' }],
  ['CLAUDE_CODE_OAUTH_TOKEN', null],
  ['CLAUDE_CODE_USE_BEDROCK', null],
])('with %s set the login on file is not the account (%j)', (name, expected) => {
  write(home, '.claude.json', config(fakeEmail));
  expect(readClaudeAccount({ [name]: placeholderValue }, home)).toEqual(expected);
});

test.each([
  ['no config file', 'elsewhere.json', config(fakeEmail)],
  ['unreadable JSON', '.claude.json', '{'],
  ['no oauthAccount', '.claude.json', JSON.stringify({ userID: 'x' })],
  ['an email-less account', '.claude.json', JSON.stringify({ oauthAccount: { emailAddress: '' } })],
  ['a config that is not an object', '.claude.json', '[]'],
])('%s reads as no account', (_name, file, body) => {
  write(home, file, body);
  expect(readClaudeAccount({}, home)).toBeNull();
});
