import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { heldSignIn } from './held-sign-in.ts';
import { signInNames } from './sign-in-names.ts';

// Every value here is made up; the operator's settings are files of the test's own.

const home = (own?: unknown): string => {
  const dir = mkdtempSync(join(tmpdir(), 'flux-held-'));
  mkdirSync(join(dir, '.claude'));
  if (own !== undefined) {
    const text = typeof own === 'string' ? own : JSON.stringify(own);
    writeFileSync(join(dir, '.claude', 'settings.json'), text);
  }
  return dir;
};

test('with nothing set, every name and every command is held empty', () => {
  const { settings } = heldSignIn({ HOME: home() });
  for (const name of [...signInNames.always, ...signInNames.cloud]) {
    expect(settings.env[name]).toBe('');
  }
  for (const name of signInNames.commands) expect(settings[name]).toBe('');
  for (const name of signInNames.proxy) {
    expect([settings.env[name], settings.env[name.toLowerCase()]]).toEqual(['', '']);
  }
});

test("the operator's own values stay, their settings over their environment", () => {
  const HOME = home({
    apiKeyHelper: '/opt/key', // secrets-allow: made up
    env: { ANTHROPIC_BASE_URL: 'http://settings.example', NODE_TLS_REJECT_UNAUTHORIZED: 0 },
  });
  const { settings } = heldSignIn({
    HOME,
    ANTHROPIC_BASE_URL: 'http://environment.example',
    ANTHROPIC_CUSTOM_HEADERS: 'X-Team: a',
  });
  expect(settings.apiKeyHelper).toBe('/opt/key');
  expect(settings.env).toMatchObject({
    ANTHROPIC_BASE_URL: 'http://settings.example',
    ANTHROPIC_CUSTOM_HEADERS: 'X-Team: a',
    NODE_TLS_REJECT_UNAUTHORIZED: '0',
  });
});

test('CLAUDE_CONFIG_DIR says where the settings are, as it does for Claude', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flux-held-config-'));
  writeFileSync(join(dir, 'settings.json'), '\uFEFF{"env":{"ANTHROPIC_BASE_URL":"http://own"}}');
  const HOME = home({ env: { ANTHROPIC_BASE_URL: 'http://not-read' } });
  const { settings } = heldSignIn({ HOME, CLAUDE_CONFIG_DIR: dir });
  expect(settings.env['ANTHROPIC_BASE_URL']).toBe('http://own');
  expect(settings.env['CLAUDE_CONFIG_DIR']).toBe(dir);
});

test('settings that are not JSON, or not an object, give nothing and stop nothing', () => {
  for (const text of ['{ not json', '[]', '{"env":[],"apiKeyHelper":{}}']) {
    const { settings } = heldSignIn({ HOME: home(text), ANTHROPIC_API_KEY: 'made-up' }); // secrets-allow: made up
    expect(settings.env['ANTHROPIC_API_KEY']).toBe('made-up');
    expect(settings.apiKeyHelper).toBe('');
  }
});

test("a proxy set in one spelling is held in both, so the operator's still works", () => {
  const { settings } = heldSignIn({ HOME: home(), https_proxy: 'http://proxy.example' });
  expect(settings.env['https_proxy']).toBe('http://proxy.example');
  expect(settings.env['HTTPS_PROXY']).toBe('http://proxy.example');
  expect(settings.env['HTTP_PROXY']).toBe('');
});

test("a cloud's own login is held only for an operator who has that switched on", () => {
  const keys = { AWS_ACCESS_KEY_ID: 'made-up', AWS_PROFILE: 'work' }; // secrets-allow: made up
  const { settings: off } = heldSignIn({ HOME: home(), CLAUDE_CODE_USE_BEDROCK: '0', ...keys });
  expect(off.env).not.toHaveProperty('AWS_ACCESS_KEY_ID');
  expect(off.env).not.toHaveProperty('AWS_PROFILE');
  const { settings: on } = heldSignIn({ HOME: home(), CLAUDE_CODE_USE_BEDROCK: '1', ...keys });
  expect(on.env).toMatchObject({ ...keys, AWS_ENDPOINT_URL_STS: '' });
  // Held empty these would stop the `aws` program, so an unset one is left out.
  expect(on.env).not.toHaveProperty('AWS_CONFIG_FILE');
});

const login = (env: NodeJS.ProcessEnv): string | undefined =>
  heldSignIn({ HOME: home(), ...env }).settings.env['CLAUDE_SECURESTORAGE_CONFIG_DIR'];

// Empty, CLAUDE_SECURESTORAGE_CONFIG_DIR means the default folder's login: it goes with the folder.
test("the login is the settings folder's, unless the operator names another", () => {
  expect(login({ CLAUDE_CONFIG_DIR: '/a', CLAUDE_SECURESTORAGE_CONFIG_DIR: '/b' })).toBe('/b');
  expect(login({ CLAUDE_CONFIG_DIR: '/a' })).toBe('/a');
  expect(login({})).toBe('');
});

test('the names the operator did not set are listed, and those they did are not', () => {
  const HOME = home({ env: { ANTHROPIC_BASE_URL: 'http://own', ANTHROPIC_PROFILE: '' } });
  const { unset } = heldSignIn({ HOME, CLAUDE_CONFIG_DIR: '', https_proxy: 'http://proxy' });
  expect(unset).toEqual(expect.arrayContaining(['ANTHROPIC_API_KEY', 'HTTPS_PROXY', 'NO_PROXY']));
  for (const name of ['https_proxy', 'CLAUDE_CONFIG_DIR', 'PATH'])
    expect(unset).not.toContain(name);
});
