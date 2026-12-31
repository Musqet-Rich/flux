import { expect, test } from 'vitest';

import { boxOf } from '../../../test/fake-program.ts';
import { personAndRepo, type TheirSettings } from '../../../test/person-and-repo.ts';
import type { RoutingSignIn } from '../agent.ts';
import { SettingsUnreadableError } from '../settings-unreadable-error.ts';
import { SignInChangedError } from '../sign-in-changed-error.ts';
import { describeAddress } from './describe-address.ts';
import { findSignIns } from './find-sign-ins.ts';
import { type HeldSignIn, type HoldFor, holdSignIn } from './hold-sign-in.ts';

const box = boxOf();
const gateway = 'https://gateway.example/v1';

interface Held extends HeldSignIn {
  // What it was started with, without `HOME`.
  readonly env: Readonly<Record<string, string>>;
}

// `HOME` is left out of what comes back, as each test has another one.
const hold = async (
  env: Readonly<Record<string, string>>,
  more: Partial<Omit<HoldFor, 'env'>> = {},
  settings: TheirSettings = {},
): Promise<Held> => {
  const { home, folder } = await personAndRepo(settings);
  const start = { folder, agreed: { beside: [] }, ...more, env: { HOME: home, ...env } };
  const held = await holdSignIn(start, box);
  const { HOME: _, ...without } = held.env;
  return { ...held, env: without };
};

// Written out, and not taken from the code: a name that goes missing there must be noticed here.
const everyName = `
  ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN ANTHROPIC_CONFIG_DIR ANTHROPIC_FEDERATION_RULE_ID
  ANTHROPIC_IDENTITY_TOKEN ANTHROPIC_IDENTITY_TOKEN_FILE ANTHROPIC_PROFILE CLAUDE_CODE_OAUTH_TOKEN
  CLAUDE_CODE_USE_ANTHROPIC_AWS CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD CLAUDE_CODE_USE_BEDROCK
  CLAUDE_CODE_USE_FOUNDRY CLAUDE_CODE_USE_GATEWAY CLAUDE_CODE_USE_GATEWAY_AUTH
  CLAUDE_CODE_USE_MANTLE CLAUDE_CODE_USE_VERTEX ANTHROPIC_CUSTOM_HEADERS
  ANTHROPIC_AWS_BASE_URL ANTHROPIC_BASE_URL ANTHROPIC_BEDROCK_BASE_URL
  ANTHROPIC_BEDROCK_MANTLE_BASE_URL ANTHROPIC_FOUNDRY_BASE_URL ANTHROPIC_GOOGLE_CLOUD_BASE_URL
  ANTHROPIC_VERTEX_BASE_URL CLAUDE_CODE_API_BASE_URL CLAUDE_CODE_CUSTOM_OAUTH_URL
  AWS_ENDPOINT_URL_BEDROCK_RUNTIME CLAUDE_CODE_HFI_BEARER_TOKEN CLAUDE_CODE_RUNNER_MODEL_SOCKET
  ANTHROPIC_AWS_API_KEY ANTHROPIC_AWS_WORKSPACE_ID ANTHROPIC_BEDROCK_REGION_PREFIX
  ANTHROPIC_BEDROCK_SERVICE_TIER ANTHROPIC_FOUNDRY_API_KEY ANTHROPIC_FOUNDRY_AUTH_TOKEN
  ANTHROPIC_FOUNDRY_RESOURCE ANTHROPIC_GOOGLE_CLOUD_LOCATION ANTHROPIC_GOOGLE_CLOUD_PROJECT
  ANTHROPIC_GOOGLE_CLOUD_WORKSPACE_ID ANTHROPIC_ORGANIZATION_ID ANTHROPIC_UNIX_SOCKET
  ANTHROPIC_VERTEX_PROJECT_ID ANTHROPIC_WORKSPACE_ID AWS_BEARER_TOKEN_BEDROCK
  ANTHROPIC_SMALL_FAST_MODEL_AWS_REGION
  CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR CLAUDE_CODE_GATEWAY_TOKEN_FILE_DESCRIPTOR
  CLAUDE_CODE_HOST_CREDS_FILE CLAUDE_CODE_HOST_GATEWAY_KEY_HELPER CLAUDE_CODE_OAUTH_REFRESH_TOKEN
  CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST
  CLAUDE_CODE_SESSIONS_OAUTH_TOKEN CLAUDE_CODE_SESSION_ACCESS_TOKEN
  CLAUDE_CODE_SKIP_ANTHROPIC_AWS_AUTH CLAUDE_CODE_SKIP_ANTHROPIC_GOOGLE_CLOUD_AUTH
  CLAUDE_CODE_SKIP_BEDROCK_AUTH CLAUDE_CODE_SKIP_FOUNDRY_AUTH CLAUDE_CODE_SKIP_MANTLE_AUTH
  CLAUDE_CODE_SKIP_VERTEX_AUTH USE_LOCAL_OAUTH USE_STAGING_OAUTH CLAUDE_LOCAL_OAUTH_API_BASE
  CLAUDE_LOCAL_OAUTH_APPS_BASE CLAUDE_LOCAL_OAUTH_CONSOLE_BASE`
  .trim()
  .split(/\s+/u);
const flux = [
  'CLAUDE_CONFIG_DIR',
  'CLAUDE_SECURESTORAGE_CONFIG_DIR',
  'DISABLE_AUTO_COMPACT',
  'DISABLE_COMPACT',
  'CLAUDE_CODE_AUTO_COMPACT_WINDOW',
];
const all = (names: readonly string[], value: string): Record<string, string> =>
  Object.fromEntries(names.map((name) => [name, value]));

test('with nothing agreed every sign-in name is held empty and out of the environment', async () => {
  const names = [...everyName, ...flux];
  const begun = { CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli' };
  const { env, settings, leftOut } = await hold({ PATH: '/bin', ...begun, ...all(names, 'x') });
  expect(new Set(leftOut)).toEqual(new Set([...Object.keys(begun), ...names]));
  expect(env).toEqual({ PATH: '/bin' });
  expect(settings).toMatchObject({ env: all(names, ''), apiKeyHelper: '', proxyAuthHelper: '' });
});

test('they are held also when none of them is there yet', async () => {
  const trust = ['NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED'];
  const names = [...everyName, ...flux, ...trust, 'CLAUDE_CODE_ENABLE_PROXY_AUTH_HELPER'];
  expect((await hold({})).settings.env).toMatchObject(all(names, ''));
});

test('a name no release had so far is held and left out too, wherever it is', async () => {
  const { env, settings, leftOut } = await hold(
    { CLAUDE_CODE_USE_NEW: '1', ANTHROPIC_NEW_THING: 'x', ANTHROPIC_MODEL: 'large' },
    {},
    { person: { env: { CLAUDE_CODE_USE_OTHER: 1 } }, repo: { env: { ANTHROPIC_NEWER: 'x' } } },
  );
  expect(leftOut).toEqual(['CLAUDE_CODE_USE_NEW', 'ANTHROPIC_NEW_THING']);
  expect(env).toEqual({ ANTHROPIC_MODEL: 'large' });
  const names = ['CLAUDE_CODE_USE_NEW', 'ANTHROPIC_NEW_THING', 'CLAUDE_CODE_USE_OTHER'];
  expect(settings.env).toMatchObject(all([...names, 'ANTHROPIC_NEWER'], ''));
});

test('whatever is left out unasked is in the list the person sees', async () => {
  const { home, folder } = await personAndRepo();
  const env = { HOME: home, ...all([...everyName, 'CLAUDE_CODE_USE_NEW'], 'x') };
  const { leftOut } = await holdSignIn({ folder, env, agreed: { beside: [] } }, box);
  const found = await findSignIns({ folder, env }, box);
  expect(new Set(found.map(({ name }) => name))).toEqual(new Set(leftOut));
});

test('a cloud and what belongs to it can be agreed to together', async () => {
  const set = { CLAUDE_CODE_USE_VERTEX: '1', ANTHROPIC_VERTEX_PROJECT_ID: 'mine' };
  const pays = { kind: 'cloud', name: 'CLAUDE_CODE_USE_VERTEX', from: 'environment' } as const;
  const project = { kind: 'other', name: 'ANTHROPIC_VERTEX_PROJECT_ID' } as const;
  const beside = [{ ...project, from: 'environment' } as const];
  const { env, settings } = await hold(
    { ...set, CLAUDE_CODE_USE_BEDROCK: '1' },
    { agreed: { pays, beside } },
  );
  expect(env).toEqual(set);
  expect(settings.env).not.toHaveProperty('ANTHROPIC_VERTEX_PROJECT_ID');
  expect(settings.env).toHaveProperty('CLAUDE_CODE_USE_BEDROCK', '');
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
  const settings = { repo: { env: { ANTHROPIC_API_KEY: 'agreed' } } }; // secrets-allow: made up
  const { repoFile: repo } = await personAndRepo(settings);
  const pays = { kind: 'key', name: 'ANTHROPIC_API_KEY', from: 'repo', file: repo } as const;
  const held = await hold({ ANTHROPIC_API_KEY: 'stray' }, { agreed: { pays, beside: [] } });
  expect(held.env).toEqual({});
  expect(JSON.stringify(held)).not.toContain('agreed');
});

test('a helper agreed to is left free, and its command is not taken', async () => {
  const settings = { person: { apiKeyHelper: 'print-key' } }; // secrets-allow: made up
  const { personFile: path } = await personAndRepo(settings);
  const pays = { kind: 'key', name: 'apiKeyHelper', from: 'person', file: path } as const;
  const held = await hold({}, { agreed: { pays, beside: [] } });
  expect(held.settings).not.toHaveProperty('apiKeyHelper');
  expect(JSON.stringify(held)).not.toContain('print-key');
});

test('an address agreed to is held at its value, so a repo cannot swap it', async () => {
  const repo = { env: { ANTHROPIC_BASE_URL: gateway } };
  const { repoFile: path } = await personAndRepo({ repo });
  const beside: RoutingSignIn[] = [
    {
      kind: 'address',
      name: 'ANTHROPIC_BASE_URL',
      from: 'repo',
      file: path,
      ...describeAddress(gateway, box.key),
    },
    {
      kind: 'headers',
      name: 'ANTHROPIC_CUSTOM_HEADERS',
      from: 'environment',
      carriesSignIn: false,
    },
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
    { agreed: { beside: [{ ...place, ...describeAddress(gateway, box.key) }] } },
  );
  await expect(swapped).rejects.toThrow(SignInChangedError);
  await expect(swapped).rejects.not.toThrow('hidden');
  const secret = 'https://user:hidden@gateway.example'; // secrets-allow: made up
  await expect(
    hold(
      { ANTHROPIC_BASE_URL: secret },
      { agreed: { beside: [{ ...place, ...describeAddress(secret, box.key) }] } },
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
  const person = {
    proxyAuthHelper: 'their own',
    env: { HTTPS_PROXY: 'http://own.example', NODE_EXTRA_CA_CERTS: '/own.pem' },
  };
  const { settings } = await hold({ HTTPS_PROXY: 'http://other.example' }, {}, { person });
  expect(settings['proxyAuthHelper']).toBe('their own');
  expect(settings.env).toMatchObject({
    HTTPS_PROXY: 'http://own.example',
    NODE_EXTRA_CA_CERTS: '/own.pem',
  });
});

test('a proxy of the repo that was agreed to is held in both spellings', async () => {
  const proxy = 'http://repo.example';
  const { repoFile: file } = await personAndRepo({ repo: { env: { https_proxy: proxy } } });
  const place = { kind: 'proxy', name: 'https_proxy', from: 'repo', file } as const;
  const beside = [{ ...place, ...describeAddress(proxy, box.key) }];
  const own = { HTTPS_PROXY: 'http://own.example', HTTP_PROXY: 'http://own.example' };
  const { env, settings } = await hold(own, { agreed: { beside } });
  const held = { HTTPS_PROXY: proxy, https_proxy: proxy, HTTP_PROXY: 'http://own.example' };
  expect(settings.env).toMatchObject(held);
  expect(env).toMatchObject(held);
});

test('a proxy of the repo that is another one by now stops the start', async () => {
  const now = { env: { HTTPS_PROXY: 'http://now.example' } };
  const { repoFile: file } = await personAndRepo({ repo: now });
  const place = { kind: 'proxy', name: 'HTTPS_PROXY', from: 'repo', file } as const;
  const beside = [{ ...place, ...describeAddress('http://then.example', box.key) }];
  await expect(hold({}, { agreed: { beside } })).rejects.toThrow(SignInChangedError);
});

test("a person's settings that cannot be read stop the start, as their proxy is in them", async () => {
  await expect(hold({}, {}, { person: 'no settings' })).rejects.toThrow(SettingsUnreadableError);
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
