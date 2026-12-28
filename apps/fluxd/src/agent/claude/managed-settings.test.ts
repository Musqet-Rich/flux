import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import { boxOf } from '../../../test/fake-program.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import type { AgreedSignIn } from '../agent.ts';
import { SettingsUnreadableError } from '../settings-unreadable-error.ts';
import type { Box } from './box.ts';
import { findSignIns } from './find-sign-ins.ts';
import { holdSignIn } from './hold-sign-in.ts';

interface Managed {
  readonly box: Box;
  readonly place: { readonly folder: string; readonly env: Readonly<Record<string, string>> };
  readonly path: (name: string) => string;
}

// `home/` is the person's. All else is where the organisation puts its settings.
const managed = async (files: Readonly<Record<string, string>>): Promise<Managed> => {
  const root = await tempFolder();
  const path = (name: string): string => join(root, name);
  await Promise.all(
    Object.entries(files).map(async ([name, text]) => {
      await mkdir(dirname(path(name)), { recursive: true });
      await writeFile(path(name), text, { mode: 0o755 });
    }),
  );
  return { box: boxOf(root), place: { folder: path('repo'), env: { HOME: path('home') } }, path };
};

const setting = (name: string, value = 'hidden'): string =>
  JSON.stringify({ env: { [name]: value } });

test('all places are looked at, and told as managed ones', async () => {
  const key = setting('ANTHROPIC_API_KEY');
  const { box, place, path } = await managed({
    'managed-settings.json': JSON.stringify({ apiKeyHelper: 'hidden', model: 'x' }), // secrets-allow: made up
    'managed-settings.d/20-b.json': key,
    'managed-settings.d/10-a.json': key,
    'managed-settings.d/.hidden.json': key,
    'managed-settings.d/read.me': key,
    'home/.claude/remote-settings.json': key,
  });
  const found = await findSignIns(place, box);
  const [kind, name, from] = ['key', 'ANTHROPIC_API_KEY', 'managed'];
  expect(found).toEqual([
    { kind, name: 'apiKeyHelper', from, file: path('managed-settings.json') },
    { kind, name, from, file: path('managed-settings.d/10-a.json') },
    { kind, name, from, file: path('managed-settings.d/20-b.json') },
    { kind, name, from, file: path('home/.claude/remote-settings.json') },
  ]);
});

test('settings from the server are found in either form', async () => {
  const text = JSON.stringify({
    settings: { apiKeyHelper: 'x', env: { ANTHROPIC_API_KEY: 'x' } },
    env: { ANTHROPIC_AUTH_TOKEN: 'x' },
  });
  const { box, place } = await managed({ 'home/.claude/remote-settings.json': text });
  const found = await findSignIns(place, box);
  expect(found.map(({ name }) => name)).toEqual([
    'ANTHROPIC_AUTH_TOKEN',
    'ANTHROPIC_API_KEY',
    'apiKeyHelper',
  ]);
});

test('what is empty in one form does not hide what is set beside it', async () => {
  const text = JSON.stringify({
    apiKeyHelper: 'x',
    env: { ANTHROPIC_AUTH_TOKEN: 'x', ANTHROPIC_API_KEY: 'x' },
    settings: { apiKeyHelper: '', env: { ANTHROPIC_AUTH_TOKEN: '', ANTHROPIC_API_KEY: 'x' } },
  });
  const names = ['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'apiKeyHelper'];
  const server = await managed({ 'home/.claude/remote-settings.json': text });
  expect((await findSignIns(server.place, server.box)).map(({ name }) => name)).toEqual(names);
  // `settings` means nothing in any other file.
  const file = await managed({ 'managed-settings.json': '{"settings":{"apiKeyHelper":"x"}}' });
  expect(await findSignIns(file.place, file.box)).toEqual([]);
});

test('preferences of macOS are read with its own program', async () => {
  const { box, place, path } = await managed({
    'claudecode.plist': setting('ANTHROPIC_API_KEY'),
    // Is told the way it is to answer, and the file last.
    plutil: '#!/bin/sh\n[ "$1 $2 $3 $4" = "-convert json -o -" ] && cat "$5"\n',
  });
  const found = await findSignIns(place, box);
  expect(found).toMatchObject([{ name: 'ANTHROPIC_API_KEY', file: path('claudecode.plist') }]);
});

test.each([
  { 'managed-settings.json': '{ hidden' },
  { 'claudecode.plist': '{}', plutil: '#!/bin/sh\necho hidden; exit 1\n' },
])('managed settings that cannot be understood are an error: %j', async (files) => {
  const { box, place } = await managed(files);
  await expect(findSignIns(place, box)).rejects.toThrow(SettingsUnreadableError);
  await expect(findSignIns(place, box)).rejects.not.toThrow('hidden');
});

test('preferences that take too long to read are an error', async () => {
  const slow = "#!/bin/sh\ntrap '' TERM; echo '{}'; for i in $(seq 40); do sleep 0.1; done\n";
  const { box, place } = await managed({ 'claudecode.plist': '{}', plutil: slow });
  const hurried = { ...box, managed: { ...box.managed, withinMs: 500 } };
  const before = performance.now();
  await findSignIns(place, hurried).catch(() => {});
  expect(performance.now() - before).toBeLessThan(3000);
});

test('a folder of them that cannot be read is an error', async () => {
  const { box, place, path } = await managed({ 'managed-settings.d/a.json': '{}' });
  await chmod(path('managed-settings.d'), 0);
  await expect(findSignIns(place, box)).rejects.toThrow(SettingsUnreadableError);
  await chmod(path('managed-settings.d'), 0o700);
});

test('the person’s own proxy needs no question, one of the organisation does', async () => {
  const { box, place } = await managed({
    'managed-settings.json': setting('HTTPS_PROXY', 'http://proxy.example'),
  });
  expect(await findSignIns(place, box)).toMatchObject([{ kind: 'proxy', from: 'managed' }]);
});

test('they cannot be held, so each has to be agreed to in its place', async () => {
  const { box, place, path } = await managed({
    'managed-settings.json': setting('ANTHROPIC_API_KEY'),
    'managed-settings.d/a.json': setting('ANTHROPIC_BASE_URL', 'https://gateway.example'),
  });
  const [key, address] = await findSignIns(place, box);
  const pays = { kind: 'key', name: 'ANTHROPIC_API_KEY', from: 'managed' } as const;
  const both = {
    pays: { ...pays, file: path('managed-settings.json') },
    beside: [address],
  } as AgreedSignIn;
  expect(key).toEqual(both.pays);
  const names = async (agreed: AgreedSignIn): Promise<readonly string[]> =>
    (await holdSignIn({ ...place, agreed }, box)).notHeld;
  expect(await names({ beside: [] })).toEqual(['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL']);
  expect(await names({ pays: both.pays, beside: [] } as AgreedSignIn)).toEqual([
    'ANTHROPIC_BASE_URL',
  ]);
  expect(await names(both)).toEqual([]);
  // The same name in another place is another one.
  const env = { ...place.env, ANTHROPIC_API_KEY: 'x' };
  const elsewhere = { ...both, pays: { ...pays, from: 'environment' } } as const;
  expect((await holdSignIn({ ...place, env, agreed: elsewhere }, box)).notHeld).toEqual([
    'ANTHROPIC_API_KEY',
  ]);
});

test('a yes to one thing is none to another in the same file', async () => {
  const env = { ANTHROPIC_API_KEY: 'x', ANTHROPIC_CUSTOM_HEADERS: 'x-api-key: x' };
  const { box, place } = await managed({ 'managed-settings.json': JSON.stringify({ env }) });
  const [pays] = await findSignIns(place, box);
  const { notHeld } = await holdSignIn(
    { ...place, agreed: { pays, beside: [] } as AgreedSignIn },
    box,
  );
  expect(notHeld).toEqual(['ANTHROPIC_CUSTOM_HEADERS']);
});

test('another account folder is told, and cannot be agreed to', async () => {
  const { box, place } = await managed({
    'managed-settings.json': setting('CLAUDE_CONFIG_DIR', '/other'),
  });
  const beside = (await findSignIns(place, box)) as AgreedSignIn['beside'];
  expect(beside).toMatchObject([{ kind: 'other', name: 'CLAUDE_CONFIG_DIR' }]);
  const { notHeld } = await holdSignIn({ ...place, agreed: { beside } }, box);
  expect(notHeld).toEqual(['CLAUDE_CONFIG_DIR']);
});

test('a second address in the other form of the server’s settings needs its own yes', async () => {
  const file = 'home/.claude/remote-settings.json';
  const settings = { env: { ANTHROPIC_BASE_URL: 'https://two.example' } };
  const env = { ANTHROPIC_BASE_URL: 'https://one.example' };
  const text = JSON.stringify({ env, settings });
  const { box, place } = await managed({ [file]: text });
  const both = (await findSignIns(place, box)) as AgreedSignIn['beside'];
  expect(both).toMatchObject([
    { origin: 'https://one.example' },
    { origin: 'https://two.example' },
  ]);
  const agreed = { beside: both.slice(0, 1) };
  const { notHeld } = await holdSignIn({ ...place, agreed }, box);
  expect(notHeld).toEqual(['ANTHROPIC_BASE_URL']);
});
