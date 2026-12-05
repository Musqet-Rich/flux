import { chmodSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { claudeAccountReader } from './claude-account-reader.ts';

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

const write = (dir: string, name: string, body: string): string => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), body);
  return join(dir, name);
};

const read = (env: NodeJS.ProcessEnv = {}) => claudeAccountReader(env, home)();

test('reads the email and organisation from ~/.claude.json, and nothing else', () => {
  write(home, '.claude.json', config(fakeEmail, 'Example Org'));
  expect(read()).toEqual({ kind: 'oauth', email: fakeEmail, org: 'Example Org' });
});

test('an account with no organisation name has no org', () => {
  write(home, '.claude.json', config(fakeEmail, ''));
  expect(read()).toEqual({ kind: 'oauth', email: fakeEmail });
});

test('with CLAUDE_CONFIG_DIR set, its .claude.json is read and the home one ignored', () => {
  write(home, '.claude.json', config('home@example.com'));
  const dir = join(home, 'alt');
  write(dir, '.claude.json', config(fakeEmail));
  expect(read({ CLAUDE_CONFIG_DIR: dir })).toEqual({ kind: 'oauth', email: fakeEmail });
});

test('a custom OAuth URL reads its own file, as Claude Code does', () => {
  write(home, '.claude.json', config('home@example.com'));
  write(home, '.claude-custom-oauth.json', config(fakeEmail));
  expect(read({ CLAUDE_CODE_CUSTOM_OAUTH_URL: 'https://login.example' })?.email).toBe(fakeEmail);
});

test('a legacy .config.json with content in the config home wins', () => {
  write(home, '.claude.json', config('new@example.com'));
  write(join(home, '.claude'), '.config.json', config(fakeEmail));
  expect(read({ CLAUDE_CONFIG_DIR: '' })?.email).toBe(fakeEmail);
});

test('an empty legacy .config.json is passed over while .claude.json exists', () => {
  write(home, '.claude.json', config(fakeEmail));
  write(join(home, '.claude'), '.config.json', '');
  expect(read()?.email).toBe(fakeEmail);
});

test('an empty writable legacy .config.json alone is the config, and has no account', () => {
  write(join(home, '.claude'), '.config.json', '');
  expect(read()).toBeNull();
});

test('an empty read-only legacy .config.json is not the config', () => {
  write(home, '.claude.json', config(fakeEmail));
  chmodSync(write(join(home, '.claude'), '.config.json', ''), 0o444);
  expect(read()?.email).toBe(fakeEmail);
});

test.each([
  [{ ANTHROPIC_API_KEY: placeholderValue }, { kind: 'api_key' }],
  [{ ANTHROPIC_AUTH_TOKEN: placeholderValue }, { kind: 'api_key' }],
  [{ CLAUDE_CODE_OAUTH_TOKEN: placeholderValue }, null],
  [{ CLAUDE_CODE_USE_BEDROCK: '1' }, null],
  [{ CLAUDE_CODE_USE_VERTEX: 'True ' }, null],
  [{ CLAUDE_CODE_USE_BEDROCK: '0' }, { kind: 'oauth', email: fakeEmail }],
  [{ ANTHROPIC_API_KEY: '' }, { kind: 'oauth', email: fakeEmail }],
])('with %j the account is %j', (env, expected) => {
  write(home, '.claude.json', config(fakeEmail));
  expect(read(env)).toEqual(expected);
});

test.each([
  ['no config file', 'elsewhere.json', config(fakeEmail)],
  ['unreadable JSON', '.claude.json', '{'],
  ['no oauthAccount', '.claude.json', JSON.stringify({ userID: 'x' })],
  ['an email-less account', '.claude.json', JSON.stringify({ oauthAccount: { emailAddress: '' } })],
  ['a config that is not an object', '.claude.json', '[]'],
])('%s reads as no account', (_name, file, body) => {
  write(home, file, body);
  expect(read()).toBeNull();
});

// A `/login` rewrites the file; the reader sees it at once, and re-parses only then.
test('a rewritten config is read again, an unchanged one from the cache', () => {
  const path = write(home, '.claude.json', config(fakeEmail));
  const reader = claudeAccountReader({}, home);
  expect(reader()?.email).toBe(fakeEmail);
  writeFileSync(path, config('other@example.com', 'Org'));
  utimesSync(path, new Date(2000), new Date(2000));
  expect(reader()).toEqual({ kind: 'oauth', email: 'other@example.com', org: 'Org' });
  const first = reader();
  expect(reader()).toBe(first);
});

// Caught mid-write, the config keeps the account last read until it parses again.
test('a config that stops parsing keeps the last account, and is read again after', () => {
  const path = write(home, '.claude.json', config(fakeEmail));
  const reader = claudeAccountReader({}, home);
  expect(reader()?.email).toBe(fakeEmail);
  writeFileSync(path, '{"oauthAcc');
  expect(reader()?.email).toBe(fakeEmail);
  writeFileSync(path, config('other@example.com'));
  utimesSync(path, new Date(3000), new Date(3000));
  expect(reader()?.email).toBe('other@example.com');
  rmSync(path);
  expect(reader()).toBeNull();
});
