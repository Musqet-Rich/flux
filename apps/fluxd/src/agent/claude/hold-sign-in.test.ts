import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../../test/temp-folder.ts';
import type { AgentStart, RoutingSignIn } from '../agent.ts';
import { SignInChangedError } from '../sign-in-changed-error.ts';
import { describeAddress } from './describe-address.ts';
import { type HeldSignIn, holdSignIn } from './hold-sign-in.ts';
import { signInNames } from './sign-in-names.ts';

const file = async (settings: object): Promise<string> => {
  const path = join(await tempFolder(), 'settings.json');
  await writeFile(path, JSON.stringify(settings));
  return path;
};

const nothing: AgentStart['agreed'] = { beside: [] };
const boxKey = Buffer.from('a made-up key');
const gateway = 'https://gateway.example/v1';

const hold = (
  env: Readonly<Record<string, string>>,
  more: Partial<Pick<AgentStart, 'agreed' | 'accountFolder'>> = {},
  person = '/nowhere/settings.json',
): Promise<HeldSignIn> => holdSignIn({ env, agreed: nothing, ...more }, { person, boxKey });

test('with nothing agreed every sign-in name is held empty and out of the environment', async () => {
  const names = [
    ...signInNames.key,
    ...signInNames.cloud,
    ...signInNames.headers,
    ...signInNames.address,
    ...signInNames.folder,
    'DISABLE_AUTO_COMPACT',
    'CLAUDE_CODE_AUTO_COMPACT_WINDOW',
  ];
  const stray = Object.fromEntries(names.map((name) => [name, 'stray']));
  const { env, settings, leftOut } = await hold({ PATH: '/bin', CLAUDECODE: '1', ...stray });
  expect(new Set(leftOut)).toEqual(new Set(['CLAUDECODE', ...names]));
  expect(env).toEqual({ PATH: '/bin' });
  expect(settings.env).toMatchObject(Object.fromEntries(names.map((name) => [name, ''])));
  expect(settings.apiKeyHelper).toBe('');
});

test('a key agreed to is left free, never held, and no other is let in with it', async () => {
  const { env, settings } = await hold(
    { ANTHROPIC_API_KEY: 'agreed', ANTHROPIC_AUTH_TOKEN: 'stray' }, // secrets-allow: made up
    {
      agreed: { pays: { kind: 'key', name: 'ANTHROPIC_API_KEY', from: 'environment' }, beside: [] },
    },
  );
  expect(env).toEqual({ ANTHROPIC_API_KEY: 'agreed' }); // secrets-allow: made up
  expect(settings.env).not.toHaveProperty('ANTHROPIC_API_KEY');
  expect(settings.env).toHaveProperty('ANTHROPIC_AUTH_TOKEN', '');
});

test('a key agreed to in a file does not let the same name in from the environment', async () => {
  const repo = await file({ env: { ANTHROPIC_API_KEY: 'agreed' } }); // secrets-allow: made up
  const pays = { kind: 'key', name: 'ANTHROPIC_API_KEY', from: 'repo', file: repo } as const;
  const held = await hold({ ANTHROPIC_API_KEY: 'stray' }, { agreed: { pays, beside: [] } });
  expect(held.env).toEqual({});
  expect(JSON.stringify(held)).not.toContain('agreed');
});

test('a helper agreed to is left free, and its command is not taken', async () => {
  const path = await file({ apiKeyHelper: 'print-key' }); // secrets-allow: made up
  const pays = { kind: 'key', name: 'apiKeyHelper', from: 'person', file: path } as const;
  const held = await hold({}, { agreed: { pays, beside: [] } });
  expect(held.settings).not.toHaveProperty('apiKeyHelper');
  expect(JSON.stringify(held)).not.toContain('print-key');
});

test('an address agreed to is held at its value, so a repo cannot swap it', async () => {
  const path = await file({ env: { ANTHROPIC_BASE_URL: gateway } });
  const beside: RoutingSignIn[] = [
    {
      kind: 'address',
      name: 'ANTHROPIC_BASE_URL',
      from: 'repo',
      file: path,
      ...describeAddress(gateway, boxKey),
    },
    { kind: 'headers', name: 'ANTHROPIC_CUSTOM_HEADERS', from: 'environment' },
  ];
  const { env, settings } = await hold(
    { ANTHROPIC_CUSTOM_HEADERS: 'x-team: a' },
    { agreed: { beside } },
  );
  expect(settings.env).toHaveProperty('ANTHROPIC_BASE_URL', gateway);
  expect(settings.env).not.toHaveProperty('ANTHROPIC_CUSTOM_HEADERS');
  expect(env).toHaveProperty('ANTHROPIC_CUSTOM_HEADERS', 'x-team: a');
});

test('what was agreed to and is gone, or is another one now, stops the start', async () => {
  const pays = { kind: 'key', name: 'ANTHROPIC_API_KEY', from: 'environment' } as const;
  await expect(hold({}, { agreed: { pays, beside: [] } })).rejects.toThrow(SignInChangedError);
  const place = { kind: 'address', name: 'ANTHROPIC_BASE_URL', from: 'environment' } as const;
  const swapped = hold(
    { ANTHROPIC_BASE_URL: 'https://gateway.example/hidden' },
    { agreed: { beside: [{ ...place, ...describeAddress(gateway, boxKey) }] } },
  );
  await expect(swapped).rejects.toThrow(SignInChangedError);
  await expect(swapped).rejects.not.toThrow('hidden');
  const secret = 'https://user:hidden@gateway.example'; // secrets-allow: made up
  await expect(
    hold(
      { ANTHROPIC_BASE_URL: secret },
      { agreed: { beside: [{ ...place, ...describeAddress(secret, boxKey) }] } },
    ),
  ).rejects.toThrow(SignInChangedError);
});

test("the person's own proxy is held in both spellings, from their environment", async () => {
  const { env, settings } = await hold({ HTTPS_PROXY: 'http://own.example', no_proxy: 'local' });
  const own = {
    HTTPS_PROXY: 'http://own.example',
    https_proxy: 'http://own.example',
    NO_PROXY: 'local',
    no_proxy: 'local',
  };
  expect(settings.env).toMatchObject({ ...own, HTTP_PROXY: '', http_proxy: '', ALL_PROXY: '' });
  expect(env).toEqual(own);
});

test("a proxy in the person's own settings wins, as it does for Claude", async () => {
  const person = await file({
    env: { HTTPS_PROXY: 'http://own.example', NODE_EXTRA_CA_CERTS: '/own.pem' },
  });
  const { settings } = await hold({ HTTPS_PROXY: 'http://other.example' }, {}, person);
  expect(settings.env).toMatchObject({
    HTTPS_PROXY: 'http://own.example',
    NODE_EXTRA_CA_CERTS: '/own.pem',
  });
});

test('an account folder is held as the place its login is read from', async () => {
  const { env, settings } = await hold(
    { CLAUDE_CONFIG_DIR: '/stray' },
    { accountFolder: '/accounts/two' },
  );
  const both = {
    CLAUDE_CONFIG_DIR: '/accounts/two',
    CLAUDE_SECURESTORAGE_CONFIG_DIR: '/accounts/two',
  };
  expect(env).toEqual(both);
  expect(settings.env).toMatchObject(both);
});
