import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, verify } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import type { ReleaseRig } from './release-rig.ts';
import { releaseRig } from './release-rig.ts';

// scripts/sign-and-publish.mjs from end to end (ADR 0022 § 7) against stand-ins for GitHub, the
// Keychain and the build (release-rig.ts), with a key made for the run.

const tag = 'v3.2.1';
const signature = (rig: ReleaseRig): string => join(rig.assets, 'manifest.json.sig');

// Every way it may stop before the key leaves the release as it was, and the key unasked.
const untouched = (rig: ReleaseRig): void => {
  expect(existsSync(signature(rig))).toBe(false);
  expect(rig.isDraft()).toBe(true);
  expect(rig.calls()).not.toContain('gh release upload');
  expect(rig.calls()).not.toContain('gh release edit');
  expect(rig.left()).toEqual([]);
};

// The key's own line of base64, and the whole as hex.
const secrets = (key: string): string[] => [
  key.split('\n')[1] ?? key,
  Buffer.from(key).toString('hex'),
];

test('builds, compares, asks once, signs the bytes it built and publishes', async () => {
  const rig = releaseRig();
  const { status, output } = await rig.run(tag);
  expect(output).toContain(`published ${tag}`);
  expect(status).toBe(0);
  expect(rig.isDraft()).toBe(false);
  expect(rig.calls()).toEqual([
    'gh api --hostname',
    'gh release view',
    'build',
    'gh release download',
    'keychain',
    'gh release upload',
    'gh release download',
    'gh release view',
    'gh release edit',
    'gh release download',
  ]);
  const signed = Buffer.from(readFileSync(signature(rig), 'utf8'), 'base64');
  const manifest = readFileSync(join(rig.assets, 'manifest.json'));
  expect(verify(null, manifest, rig.key, signed)).toBe(true);
  // What the operator is shown before the question, and what they are told about it.
  const asked = output.indexOf('keychain password');
  for (const shown of ['version 3.2.1', 'commit  ', 'index.mjs', 'manifest.json']) {
    expect(output.indexOf(shown)).toBeGreaterThan(-1);
    expect(output.indexOf(shown)).toBeLessThan(asked);
  }
  expect(output).toContain('Never press "Always Allow"');
  // The key is nowhere but in the script's memory.
  for (const secret of secrets(rig.key)) {
    expect(output).not.toContain(secret);
    expect(rig.given()).not.toContain(secret);
  }
  expect(rig.left()).toEqual([]);
});

test('a key the Keychain prints as hex signs too', async () => {
  const rig = releaseRig();
  rig.answer(`${Buffer.from(rig.key).toString('hex')}\n`);
  expect((await rig.run(tag)).status).toBe(0);
  expect(rig.isDraft()).toBe(false);
});

test('a cancelled prompt or a wrong password stops it, and a second run works', async () => {
  const rig = releaseRig();
  const { key } = rig;
  // Whatever it printed before it failed is not used, nor shown.
  rig.answer(key, 128);
  const { status, output } = await rig.run(tag);
  expect(status).toBe(1);
  expect(output).toContain('cancelled, or a wrong password');
  for (const secret of secrets(key)) expect(output).not.toContain(secret);
  untouched(rig);
  expect(rig.calls().filter((call) => call === 'keychain')).toHaveLength(1);
  rig.answer(key);
  expect((await rig.run(tag)).status).toBe(0);
  expect(rig.isDraft()).toBe(false);
});

test('a Keychain without the item is said to be so', async () => {
  const rig = releaseRig();
  rig.answer('', 44);
  expect((await rig.run(tag)).output).toContain('the Keychain has no item flux-release-signing');
  untouched(rig);
});

test('a key the daemons do not trust signs nothing', async () => {
  const rig = releaseRig();
  const { privateKey } = generateKeyPairSync('ed25519');
  const stranger = privateKey.export({ type: 'pkcs8', format: 'pem' });
  rig.answer(stranger);
  const unknown = await rig.run(tag);
  expect(unknown.status).toBe(1);
  expect(unknown.output).toContain('not one the daemons trust');
  expect(unknown.output).not.toContain(secrets(stranger)[0]);
  untouched(rig);
});

const garbage = ['', 'hunter2', 'deadbeef', '-----BEGIN PRIVATE KEY-----\nMC4CAQAw']; // secrets-allow: made up

test.each(garbage)('what is no key signs nothing and is not shown: %j', async (bytes) => {
  const rig = releaseRig();
  rig.answer(bytes);
  const { status, output } = await rig.run(tag);
  expect(status).toBe(1);
  expect(output).toContain('what was read is not a private key');
  expect(output).not.toMatch(/hunter2|deadbeef|MC4CAQAw/u);
  untouched(rig);
});

// Puts other bytes in a file of the draft.
const swap = (name: string, bytes: string) => (rig: ReleaseRig) => {
  writeFileSync(join(rig.assets, name), bytes);
};

const swaps: [string, (rig: ReleaseRig) => void][] = [
  ['index.mjs', swap('index.mjs', 'other')],
  ['manifest.json', swap('manifest.json', '{}')],
  ['extra.mjs', swap('extra.mjs', 'more')],
  [
    'flux-mcp.mjs',
    (rig) => {
      rmSync(join(rig.assets, 'flux-mcp.mjs'));
    },
  ],
];

test.each(swaps)(
  'a draft whose %s differs from the build is not signed, and the key is not asked for',
  async (name, change) => {
    const rig = releaseRig();
    change(rig);
    const { status, output } = await rig.run(tag);
    expect(status).toBe(1);
    expect(output).toContain(`differs from the one built here: ${name}\n`);
    expect(rig.calls()).not.toContain('keychain');
    untouched(rig);
  },
);

test.each(['index.mjs', 'manifest.json', 'manifest.json.sig'])(
  '%s swapped after the upload stops it before it is published',
  async (name) => {
    const rig = releaseRig();
    rig.change('on-upload', name, 'other');
    const { status, output } = await rig.run(tag);
    expect(status).toBe(1);
    expect(output).toContain(`differs from the one built here: ${name}\n`);
    expect(rig.isDraft()).toBe(true);
    expect(rig.calls()).not.toContain('gh release edit');
  },
);

test('a file swapped as it is published is said, with the way to take it back', async () => {
  const rig = releaseRig();
  rig.change('on-publish', 'index.mjs', 'other');
  const { status, output } = await rig.run(tag);
  expect(status).toBe(1);
  expect(output).toContain('differs from the one built here: index.mjs\n');
  expect(output).toMatch(/gh release edit v3\.2\.1 --repo \S+ --draft=true/u);
});

test('a last download that fails asks to compare again, not to take the release back', async () => {
  const rig = releaseRig();
  rig.github({ offline: true });
  const { status, output } = await rig.run(tag);
  expect(status).toBe(1);
  expect(output).toMatch(/Compare again.*\n {2}gh release download v3\.2\.1 --repo \S+ --dir/u);
  expect(output).not.toContain('Take it back');
});

test('a tag that is another commit on GitHub, or published, or not here, is refused', async () => {
  const moved = releaseRig();
  moved.github({ sha: 'f'.repeat(40) });
  expect((await moved.run(tag)).output).toContain(`${'f'.repeat(40)} on GitHub`);
  untouched(moved);
  expect(moved.calls()).toEqual(['gh api --hostname']);

  const out = releaseRig();
  out.github({ draft: false });
  expect((await out.run(tag)).output).toContain('published already');
  expect(out.calls()).not.toContain('build');

  const unknown = releaseRig();
  expect((await unknown.run('v9.9.9')).output).toContain('this repository has no tag v9.9.9');
  expect((await unknown.run('3.2.1')).output).toContain('usage:');
  expect((await unknown.run('v3.2.1/../x')).output).toContain('usage:');
  expect(unknown.calls()).toEqual([]);
});

test('a Node other than the pinned one is refused before anything is looked at', async () => {
  const rig = releaseRig('1.2.3');
  expect((await rig.run(tag)).output).toContain('is built with Node 1.2.3');
  expect(rig.calls()).toEqual([]);
});

test('what is built is the tag, whatever the working tree holds', async () => {
  const rig = releaseRig();
  writeFileSync(join(rig.repo, 'built/index.mjs'), 'an edit that is not in the tag');
  expect((await rig.run(tag)).status).toBe(0);
});

test('--key signs from a file and leaves the Keychain alone', async () => {
  const rig = releaseRig();
  const path = join(rig.dir, 'spare.pem');
  writeFileSync(path, rig.key);
  const { status, output } = await rig.run(tag, '--key', path);
  expect(status).toBe(0);
  expect(output).not.toContain('Always Allow');
  expect(rig.calls()).not.toContain('keychain');
  const missing = releaseRig();
  expect((await missing.run(tag, '--key', join(missing.dir, 'none'))).output).toContain(
    'cannot be read',
  );
  untouched(missing);
});

test('the scripts name no reader but the system one, by its full path', () => {
  const grep = ['-rlE', "'(/usr/bin/)?security'", 'scripts', 'apps/daemon/src'];
  const root = join(import.meta.dirname, '../../..');
  const files = execFileSync('grep', grep, { cwd: root, encoding: 'utf8' }).trim();
  expect(files).toBe('scripts/release-key.mjs');
});
