import type { KeyObject } from 'node:crypto';
import { assert, expect, test } from 'vitest';

import { makeManifest } from '../../apps/fluxd/src/release/make-manifest.ts';
import { signManifest } from '../../apps/fluxd/src/release/sign-manifest.ts';
import { verifyRelease } from '../../apps/fluxd/src/release/verify-release.ts';
import { BuildError } from '../build-error.ts';
import type { SigningOptions } from './sign-release.ts';
import { pretend, type PretendGitHub } from './test/pretend-github.ts';
import { signingTrial, type Trial } from './test/signing-trial.ts';

// The signer up to the moment of publishing. `after-publishing.test.ts` has what comes then.

const { bytesOf, tagged, files, toMake } = pretend;
const { keyPair, trial } = signingTrial;
const signatureName = 'manifest.json.sig';

const failing = (): never => {
  throw new BuildError('gh release did not work.');
};

const cancelled = (): KeyObject => {
  throw new BuildError('cancelled');
};

// It stopped before the key, and the draft is as it was.
const untouched = ({ github, asked }: Trial): void => {
  expect(asked()).toBe(0);
  expect(github.done).toEqual([]);
};

test('signs what was built here and publishes it as a candidate', async () => {
  const one = trial();
  await one.run();
  expect(one.asked()).toBe(1);
  expect(one.github.done).toEqual(['upload', 'describe', 'publish']);
  const signature = one.github.assets.get(signatureName);
  assert(signature !== undefined);
  const manifest = makeManifest(toMake);
  expect(
    verifyRelease({ manifest, signature, version: tagged.version, keys: [one.trusted] }).ok,
  ).toBe(true);
  // Whoever types the version has seen what it is about.
  const text = one.said.join('\n');
  for (const shown of [
    tagged.version,
    tagged.commit,
    ...files.keys(),
    'manifest.json',
    one.github.state.image,
  ]) {
    expect(text).toContain(shown);
  }
});

test('an image that is not of this build stops it before the key', async () => {
  const one = trial();
  await expect(
    one.run({ image: () => Promise.reject(new BuildError('another image')) }),
  ).rejects.toThrow('another image');
  untouched(one);
});

const moved = 'f'.repeat(40);

test.each<[string, (github: PretendGitHub) => unknown, string]>([
  ['a tag that is at another commit', ({ state }) => (state.commit = moved), moved],
  ['a commit that is not on v3', ({ state }) => (state.onV3 = false), 'is not on v3'],
  ['a check that is not green', ({ state }) => state.bad.push('e2e'), 'e2e'],
  ['a tag without a draft', ({ state }) => state.releases.pop(), 'has no draft'],
  [
    'two releases for the tag',
    ({ state }) => state.releases.push({ draft: true, prerelease: true }),
    'more than one',
  ],
  [
    'a draft of a full release',
    ({ state }) => (state.releases = [{ draft: true, prerelease: false }]),
    'not marked as a prerelease',
  ],
  ['a latest release of V3', ({ state }) => (state.latest = 'v3.0.0-rc.0'), 'v3.0.0-rc.0'],
  ['a latest release that is a full one of V3', ({ state }) => (state.latest = 'v3.0.0'), 'v3.0.0'],
  ['an empty answer for the latest', ({ state }) => (state.latest = ''), 'latest release'],
])('%s is refused before anything is built', async (_, change, words) => {
  const one = trial();
  change(one.github);
  let built = 0;
  const build: SigningOptions['build'] = () => {
    built += 1;
    return { tagged, files, manifest: makeManifest(toMake) };
  };
  await expect(one.run({ build })).rejects.toThrow(words);
  expect(built).toBe(0);
  untouched(one);
});

const swaps: [string, (assets: Map<string, Uint8Array>) => unknown][] = [
  ...[...files.keys(), 'manifest.json'].flatMap((name): typeof swaps => [
    [name, (assets) => assets.set(name, bytesOf('other'))],
    [name, (assets) => assets.delete(name)],
  ]),
  ['more.mjs', (assets) => assets.set('more.mjs', bytesOf('more'))],
];

test.each(swaps)('a draft in which %s is another one is not signed', async (name, change) => {
  const one = trial();
  change(one.github.assets);
  await expect(one.run()).rejects.toThrow(`is not what was built here: ${name}`);
  untouched(one);
});

test('only if something differs does it say that another Node may be why', async () => {
  const wrongNode = 'This is Node 26.1.0.';
  const fine = trial();
  await fine.run({ wrongNode });
  expect(fine.said.join('\n')).not.toContain(wrongNode);
  const one = trial();
  one.github.assets.set('fluxd.mjs', bytesOf('other'));
  await expect(one.run({ wrongNode })).rejects.toThrow(wrongNode);
});

test.each(['manifest.json', signatureName, 'index.mjs'])(
  'a build with a file called %s is not signed, though the draft has the same',
  async (name) => {
    const one = trial();
    const more = new Map([...files, [name, bytesOf('x')] as const]);
    one.github.assets.set(name, bytesOf('x'));
    const build = () => ({ tagged, files: more, manifest: makeManifest(toMake) });
    await expect(one.run({ build })).rejects.toThrow(name);
    untouched(one);
  },
);

test('a manifest that says something else than the files is not signed', async () => {
  const one = trial();
  const manifest = makeManifest({
    ...toMake,
    files: new Map([...files, ['fluxd.mjs', bytesOf('x')]]),
  });
  one.github.assets.set('manifest.json', manifest);
  const build = () => ({ tagged, files, manifest });
  await expect(one.run({ build })).rejects.toThrow('fluxd.mjs');
  untouched(one);
});

test('a build of another commit than the one that was typed is not signed', async () => {
  const one = trial();
  const other = { ...tagged, commit: moved };
  const manifest = makeManifest({ ...toMake, commit: moved });
  one.github.assets.set('manifest.json', manifest);
  await expect(one.run({ build: () => ({ tagged: other, files, manifest }) })).rejects.toThrow(
    moved,
  );
  untouched(one);
});

test.each(['', '3.0.0', 'yes'])('without the version typed out (%j) it stops', async (typed) => {
  const one = trial();
  await expect(one.run({ askVersion: () => Promise.resolve(typed) })).rejects.toThrow(
    'Nothing was signed',
  );
  untouched(one);
});

test('a prompt that is cancelled leaves the draft as it is, and it can be run again', async () => {
  const one = trial();
  await expect(one.run({ key: cancelled })).rejects.toThrow('cancelled');
  expect(one.github.done).toEqual([]);
  await one.run();
  expect(one.github.done).toEqual(['upload', 'describe', 'publish']);
});

test('a key that no box trusts publishes nothing', async () => {
  const one = trial();
  await expect(one.run({ key: () => keyPair().key })).rejects.toThrow('no box trusts');
  expect(one.github.done).toEqual([]);
});

test('a good signature from a run that was cut off is taken over without the key', async () => {
  const one = trial();
  one.github.assets.set(signatureName, signManifest(makeManifest(toMake), one.key));
  await one.run();
  expect(one.asked()).toBe(0);
  expect(one.github.done).toEqual(['describe', 'publish']);
});

test('one that is not good is replaced', async () => {
  const one = trial();
  one.github.assets.set(signatureName, signManifest(makeManifest(toMake), keyPair().key));
  await one.run();
  expect(one.asked()).toBe(1);
  expect(one.github.done).toEqual(['upload', 'describe', 'publish']);
});

test.each<[string, (github: PretendGitHub) => unknown, string]>([
  ['a file', ({ assets }) => assets.set('fluxd.mjs', bytesOf('other')), 'fluxd.mjs'],
  ['the signature', ({ assets }) => assets.set(signatureName, bytesOf('other')), signatureName],
  ['the tag', ({ state }) => (state.commit = moved), moved],
  [
    'the draft, by somebody who published it',
    ({ state }) => (state.releases = [{ draft: false, prerelease: true }]),
    'published already',
  ],
])('%s that changes after the signature came stops it', async (_, change, words) => {
  const one = trial();
  one.github.at('after upload', () => {
    change(one.github);
  });
  await expect(one.run()).rejects.toThrow(words);
  expect(one.github.done).toEqual(['upload']);
});

test.each<[string, (github: PretendGitHub) => unknown, string]>([
  [
    'the draft is published',
    ({ state }) => (state.releases = [{ draft: false, prerelease: true }]),
    'published already',
  ],
  ['the tag is moved', ({ state }) => (state.commit = moved), moved],
])('if %s while the key is asked for, nothing is uploaded', async (_, change, words) => {
  const one = trial();
  const key = () => {
    change(one.github);
    return one.key;
  };
  await expect(one.run({ key })).rejects.toThrow(words);
  expect(one.github.done).toEqual([]);
});

test('an upload that fails says that nothing is public and it can be run again', async () => {
  const one = trial();
  one.github.at('before upload', failing);
  await expect(one.run()).rejects.toThrow(
    /gh release did not work\.\n.*nothing is public.*run the same command again/iu,
  );
  expect(one.github.done).toEqual([]);
});

test('a draft that cannot be loaded names the way out', async () => {
  const one = trial();
  const run = one.run({ github: { ...one.github, load: failing } });
  await expect(run).rejects.toThrow(
    'gh release delete-asset v3.0.0-rc.1 manifest.json.sig --repo github.com/Musqet-Rich/flux',
  );
  // It was not asked again, and that line would harm a public one.
  await expect(run).rejects.toThrow(/was a draft a moment ago[^]*only if it is still a draft/u);
  await expect(run).rejects.not.toThrow(/nothing is public/iu);
});
