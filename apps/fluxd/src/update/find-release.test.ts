import { expect, test } from 'vitest';

import examples from '../../test/fixtures/release/examples.json' with { type: 'json' };
import { madeRelease } from '../../test/made-release.ts';
import type { StandInReleases } from '../../test/stand-in-releases.ts';
import { standInReleases } from '../../test/stand-in-releases.ts';
import { releaseLimits } from '../release/release-limits.ts';
import { releaseVersion } from '../release/release-version.ts';
import type { Finding, ToFind } from './find-release.ts';
import { findRelease } from './find-release.ts';

const { bytesOf, testKey, signed } = madeRelease;
const { signal } = new AbortController();

const find = (
  { source, keys }: StandInReleases,
  running: string,
  about: Partial<ToFind> = {},
): Promise<Finding> => findRelease({ running, highest: undefined, signal, source, keys, ...about });

const saysOf = (finding: Finding): string =>
  finding.ok ? finding.release.manifest.version : finding.why;

const withVersions = async (versions: readonly string[]): Promise<StandInReleases> => {
  const github = await standInReleases();
  for (const version of versions) github.publish(version);
  return github;
};

test.each([
  { there: ['3.0.0-rc.10', '3.0.0-rc.9'], running: '3.0.0-rc.8', found: '3.0.0-rc.10' },
  { there: ['3.0.0', '3.0.0-rc.11'], running: '3.0.0-rc.10', found: '3.0.0' },
  { there: ['3.0.0-rc.1', '3.0.0-rc.2'], running: '3.0.0-rc.2', found: 'none' },
  { there: [], running: '3.0.0-rc.2', found: 'none' },
  // A released box passes over the candidates.
  { there: ['3.0.1', '3.1.0-rc.1'], running: '3.0.0', found: '3.0.1' },
  { there: ['3.1.0-rc.1'], running: '3.0.0', found: 'not_for_this_box' },
  // A candidate goes on in its own line only, or to a release.
  { there: ['3.1.0-rc.1', '3.0.0-rc.3'], running: '3.0.0-rc.2', found: '3.0.0-rc.3' },
  { there: ['3.0.1', '4.0.0'], running: '3.0.0', found: '3.0.1' },
  { there: ['4.0.0'], running: '3.0.0', found: 'not_for_this_box' },
])('$running with $there: $found', async ({ there, running, found }) => {
  expect(saysOf(await find(await withVersions(there), running))).toBe(found);
});

test('gives what was signed, as it came', async () => {
  const github = await standInReleases();
  const release = github.publish('3.0.0-rc.3');
  const finding = await find(github, '3.0.0-rc.2');
  expect(finding).toMatchObject({
    ok: true,
    release: {
      signed: {
        manifest: Buffer.from(release.manifest),
        signature: Buffer.from(release.signature),
      },
    },
  });
});

// Went back from the highest it has taken, which it may take again, but nothing between.
test.each([
  { there: ['3.0.0-rc.3'], found: 'none' },
  { there: ['3.0.0-rc.3', '3.0.0-rc.4'], found: '3.0.0-rc.4' },
  { there: ['3.0.0-rc.3', '3.0.0-rc.5'], found: '3.0.0-rc.5' },
])('running rc.2 after rc.4, with $there: $found', async ({ there, found }) => {
  const highest = releaseVersion.read('3.0.0-rc.4');
  const github = await withVersions(there);
  expect(saysOf(await find(github, '3.0.0-rc.2', { highest }))).toBe(found);
});

test('refuses an old signed release under a new tag', async () => {
  const github = await standInReleases();
  const old = signed(github.key.key, { version: '3.0.0-rc.1' });
  github.put('v3.0.0-rc.9', { 'manifest.json': old.manifest, 'manifest.json.sig': old.signature });
  expect(await find(github, '3.0.0-rc.2')).toEqual({ ok: false, why: 'not_trusted' });
});

test('passes over one that nobody trusted has signed, for the next good one', async () => {
  const github = await standInReleases();
  github.publish('3.0.0-rc.3');
  github.publish('3.0.0-rc.4', {}, testKey());
  // One without a manifest.
  github.put('v3.0.0-rc.5', {});
  // And says that there was one, but not which, as nobody has signed that.
  expect(await find(github, '3.0.0-rc.2')).toMatchObject({
    ok: true,
    release: { manifest: { version: '3.0.0-rc.3' } },
    newerNotTrusted: true,
  });
  expect(saysOf(await find(github, '3.0.0-rc.3'))).toBe('not_trusted');
});

test('says nothing of the kind if what was passed over is only not for this box', async () => {
  const github = await withVersions(['3.0.1', '3.1.0-rc.1']);
  expect(await find(github, '3.0.0')).toMatchObject({ ok: true, newerNotTrusted: false });
});

// One with nothing in it is not trusted.
const withEmpty = async (many: number): Promise<StandInReleases> => {
  const github = await withVersions(['3.0.0-rc.3']);
  for (let at = 0; at < many; at += 1) github.put(`v3.0.0-rc.${String(100 + at)}`, {});
  return github;
};

test('looks at the newest twenty and at no more, and then does not say that there is none', async () => {
  const few = await withEmpty(19);
  expect(saysOf(await find(few, '3.0.0-rc.2'))).toBe('3.0.0-rc.3');
  const many = await withEmpty(45);
  expect(await find(many, '3.0.0-rc.2')).toEqual({ ok: false, why: 'not_trusted' });
  expect(many.asked).toHaveLength(1 + 20 * 2);
});

test.each([
  ['3.0.0', '3.0.1', '3.1.0-rc.'],
  ['3.0.0-rc.2', '3.0.0-rc.3', '3.1.0-rc.'],
])('%s finds %s behind many that are not for it', async (running, good, others) => {
  const github = await withVersions([good]);
  for (let at = 1; at <= 25; at += 1) github.publish(`${others}${String(at)}`);
  expect(await find(github, running)).toMatchObject({
    ok: true,
    release: { manifest: { version: good } },
    newerNotTrusted: false,
  });
});

test('looks at the newest alone if none is for this box, and says why as it was signed', async () => {
  const github = await standInReleases();
  for (let at = 1; at <= 25; at += 1) github.publish(`3.1.0-rc.${String(at)}`);
  expect(await find(github, '3.0.0')).toEqual({
    ok: false,
    why: 'not_for_this_box',
    says: '3.1.0-rc.25 is a candidate, and 3.0.0 is a release.',
  });
  expect(github.asked.slice(1)).toEqual([
    '/files/v3.1.0-rc.25/manifest.json',
    '/files/v3.1.0-rc.25/manifest.json.sig',
  ]);
  // The list alone gives no reason.
  github.publish('3.1.0-rc.26', {}, testKey());
  expect(await find(github, '3.0.0')).toEqual({ ok: false, why: 'not_trusted' });
});

test('says that it is unreachable if an older one cannot be had after one that is not trusted', async () => {
  const github = await withVersions(['3.0.0-rc.3']);
  github.put('v3.0.0-rc.4', {});
  github.answer('/files/v3.0.0-rc.3/manifest.json', (answer) => answer.writeHead(500).end());
  expect(await find(github, '3.0.0-rc.2')).toEqual({ ok: false, why: 'unreachable' });
});

test.each([
  ['manifest.json', releaseLimits.manifest],
  ['manifest.json.sig', releaseLimits.signature],
])('reads no more of %s than it may weigh', async (name, most) => {
  const github = await withVersions(['3.0.0-rc.3']);
  // Whoever waited for more would wait until the time is over.
  github.answer(`/files/v3.0.0-rc.3/${name}`, (answer) => answer.write('x'.repeat(most + 1)));
  const finding = await find(github, '3.0.0-rc.2', { limits: { small: 1000 } });
  expect(finding).toEqual({ ok: false, why: 'not_trusted' });
});

test('takes no older one while the newest cannot be had, and finds it at the next try', async () => {
  const github = await withVersions(['3.0.0-rc.3', '3.0.0-rc.4']);
  github.answer('/files/v3.0.0-rc.4/manifest.json.sig', (answer) => answer.writeHead(503).end());
  expect(await find(github, '3.0.0-rc.2')).toEqual({ ok: false, why: 'unreachable' });
  github.publish('3.0.0-rc.4');
  expect(saysOf(await find(github, '3.0.0-rc.2'))).toBe('3.0.0-rc.4');
});

test('is unreachable without the list, and when all of it lasts too long', async () => {
  const github = await withVersions(['3.0.0-rc.3']);
  github.answer('/files/v3.0.0-rc.3/manifest.json', () => {});
  const limits = { find: 100 };
  expect(saysOf(await find(github, '3.0.0-rc.2', { limits }))).toBe('unreachable');
  github.answer('/list', (answer) => answer.writeHead(500).end());
  expect(saysOf(await find(github, '3.0.0-rc.2'))).toBe('unreachable');
});

test('ends when it is told to', async () => {
  const github = await withVersions(['3.0.0-rc.3']);
  const stop = new AbortController();
  github.answer('/list', () => {
    stop.abort();
  });
  expect(saysOf(await find(github, '3.0.0-rc.2', { signal: stop.signal }))).toBe('unreachable');
});

test('a build from a checkout asks nobody', async () => {
  const github = await withVersions(['3.0.0']);
  expect(await find(github, '3.0.0-dev.0')).toEqual({
    ok: false,
    why: 'not_for_this_box',
    says: 'This fluxd (3.0.0-dev.0) is not a release, so it cannot be updated.',
  });
  expect(github.asked).toEqual([]);
});

test('says why in words of its own, with nothing that is not signed', async () => {
  const github = await withVersions(['3.1.0-rc.1']);
  expect(await find(github, '3.0.0')).toEqual({
    ok: false,
    why: 'not_for_this_box',
    says: '3.1.0-rc.1 is a candidate, and 3.0.0 is a release.',
  });
});

test('says it of the newest if none will do', async () => {
  const github = await withVersions(['3.1.0-rc.1', '4.0.0']);
  expect(await find(github, '3.0.0')).toMatchObject({
    says: '4.0.0 is another major version than 3.0.0, and a box does not update to that.',
  });
});

const bad = examples.examples
  .filter(({ reads }) => reads !== 'release')
  .map(({ name, version, manifest, signature, spacesAfter }) => ({
    name,
    version,
    manifest: bytesOf(manifest + ' '.repeat(spacesAfter ?? 0)),
    signature: bytesOf(signature),
    // Those with a version that is none are not even asked for.
    why: releaseVersion.read(version) === undefined ? 'none' : 'not_trusted',
  }));

test.each(bad)('takes none of the bad examples: $name', async (example) => {
  const github = await standInReleases();
  github.put(`v${example.version}`, {
    'manifest.json': example.manifest,
    'manifest.json.sig': example.signature,
  });
  const finding = await find(github, '3.0.0-rc.1', { keys: [examples.key] });
  expect(finding).toEqual({ ok: false, why: example.why });
});
