import { assert, expect, test } from 'vitest';

import { makeManifest } from '../../apps/fluxd/src/release/make-manifest.ts';
import { signManifest } from '../../apps/fluxd/src/release/sign-manifest.ts';
import { BuildError } from '../build-error.ts';
import { NoAnswer } from './no-answer.ts';
import { pretend, type PretendGitHub } from './test/pretend-github.ts';
import { signingTrial, type Trial } from './test/signing-trial.ts';

// The signer from the moment of publishing on. Whatever happens then, it says what is public.

const { bytesOf, files, tagged, toMake } = pretend;
const { keyPair, onlyTheLook, published, takeBack, trial } = signingTrial;
const tag = `v${tagged.version}`;
const throws = (error: Error) => (): never => {
  throw error;
};
const cutLine = throws(new NoAnswer('gh release did not work.'));

// Answers as `ask` does until it is published, and then no more.
const untilPublished =
  <Args extends unknown[], Answer>(
    { done }: PretendGitHub,
    ask: (...args: Args) => Answer,
    fail: () => never,
  ) =>
  (...args: Args): Answer =>
    done.includes('publish') ? fail() : ask(...args);

const saidBy = ({ said }: Trial): string => said.join('\n');

const wrongs: [string, (github: PretendGitHub) => unknown, string][] = [
  ['a file is another one', ({ assets }) => assets.set('fluxd.mjs', bytesOf('other')), 'fluxd.mjs'],
  ['the signature is gone', ({ assets }) => assets.delete('manifest.json.sig'), 'json.sig'],
  [
    'the signature is of another key',
    ({ assets }) =>
      assets.set('manifest.json.sig', signManifest(makeManifest(toMake), keyPair().key)),
    'json.sig',
  ],
  ['the tag was moved', ({ state }) => (state.commit = 'f'.repeat(40)), 'f'.repeat(40)],
  [
    'it is a full release',
    ({ state }) => (state.releases = [{ draft: false, prerelease: false }]),
    'not one published prerelease',
  ],
  [
    'there is a second one',
    ({ state }) => state.releases.push({ draft: true, prerelease: true }),
    'not one published prerelease',
  ],
  ['it is the latest one now', ({ state }) => (state.latest = tag), tag],
];

const wrongNode = 'This is Node 26.1.0. That may be why.';

test('another Node does not make a public release bad', async () => {
  const one = await published();
  const { image } = one.github.state;
  const right = files.get('fluxd.mjs');
  assert(right !== undefined);
  one.github.assets.set('fluxd.mjs', bytesOf('other'));
  const run = one.run({ wrongNode });
  await expect(run).rejects.toThrow(onlyTheLook);
  await expect(run).rejects.toThrow(wrongNode);
  await expect(run).rejects.not.toThrow(takeBack);
  one.github.assets.set('fluxd.mjs', right);
  await expect(
    one.run({ wrongNode, image: () => Promise.reject(new BuildError('another image')) }),
  ).rejects.toThrow(onlyTheLook);
  await one.run({ wrongNode, image: () => Promise.resolve(image) });
});

test('with another Node what does not depend on it still counts', async () => {
  const one = await published();
  one.github.state.commit = 'f'.repeat(40);
  await expect(one.run({ wrongNode })).rejects.toThrow(takeBack);
});

test('right after signing, another Node has shown that it builds the same', async () => {
  const one = trial();
  one.github.at('after publish', () => one.github.assets.delete('fluxd.mjs'));
  await expect(one.run({ wrongNode })).rejects.toThrow(takeBack);
});

test('an image that is not of this build is noticed when it is run again', async () => {
  const one = await published();
  const failing = (why: Error) => one.run({ image: () => Promise.reject(why) });
  await expect(failing(new BuildError('another image'))).rejects.toThrow(takeBack);
  await expect(failing(new NoAnswer('ghcr.io does not answer'))).rejects.toThrow(onlyTheLook);
});

test.each(wrongs)('if it is out and %s, it is to be taken back', async (_, change, why) => {
  const one = trial();
  one.github.at('after publish', () => {
    change(one.github);
  });
  await expect(one.run()).rejects.toThrow(takeBack);
  await expect(one.run()).rejects.toThrow(why);
});

test.each(wrongs)('the same if publishing was reported as failed and %s', async (_, change) => {
  const one = trial();
  one.github.at('after publish', () => {
    change(one.github);
    cutLine();
  });
  await expect(one.run()).rejects.toThrow(takeBack);
});

test('if it is a draft again right after, it is not said to be well', async () => {
  const one = trial();
  one.github.at('after publish', () => {
    one.github.state.releases = [{ draft: true, prerelease: true }];
  });
  await expect(one.run()).rejects.toThrow('not one published prerelease');
});

test('published but reported as failed, and all is well: it says that it is out', async () => {
  const one = trial();
  one.github.at('after publish', cutLine);
  await one.run();
  expect(saidBy(one)).toMatch(/gh release did not work\.[^]*is published as a prerelease/u);
});

test('not published: it says that nothing is public', async () => {
  const one = trial();
  one.github.at('before publish', cutLine);
  await expect(one.run()).rejects.toThrow(
    /gh release did not work\.\n.*nothing is public.*run the same command again/iu,
  );
  one.github.at('before publish', () => 'well');
  await one.run();
  // The signature of the first run is taken over.
  expect(one.asked()).toBe(1);
  expect(one.github.done).toEqual(['upload', 'describe', 'describe', 'publish']);
});

test('if GitHub cannot be asked after a failed publish, that is said', async () => {
  const one = trial();
  one.github.at('after publish', cutLine);
  const releases = untilPublished(one.github, one.github.releases, cutLine);
  await expect(one.run({ github: { ...one.github, releases } })).rejects.toThrow(
    /not known whether v3\.0\.0-rc\.1 is public[^]*run the same command again/iu,
  );
});

test.each([
  ['a full disk', new Error('ENOSPC: no space left on device')],
  ['GitHub that does not answer', new NoAnswer('gh api did not work.')],
])('a look that fails by %s is not taken for a bad release', async (_, error) => {
  const one = trial();
  const { github } = one;
  const latest = untilPublished(github, github.latest, throws(error));
  const run = one.run({ github: { ...github, latest } });
  await expect(run).rejects.toThrow(onlyTheLook);
  await expect(run).rejects.toThrow(error.message);
  await expect(run).rejects.not.toThrow(takeBack);
});

test('a new release of V2 in the meantime is mentioned, no more', async () => {
  const one = trial();
  one.github.at('after publish', () => {
    one.github.state.latest = 'v2.0.5';
  });
  await one.run();
  expect(saidBy(one)).toContain('The latest release was v2.0.4 and is v2.0.5 now');
});

test('what is published gets its title and notes anew', async () => {
  const one = trial();
  await one.run();
  const { words } = one.github.state;
  assert(words !== undefined);
  expect(words.title).toBe('Flux 3.0.0-rc.1');
  expect(words.notes).toContain(tagged.commit);
  expect(words.notes).toContain(one.github.state.image);
});

test('run again on a published one, it only looks', async () => {
  const one = await published();
  await one.run({ askVersion: throws(new Error('it asked')) });
  expect(one.asked()).toBe(1);
  expect(one.github.done).toEqual([]);
  expect(saidBy(one)).toContain('is public, and all of it is as it was built here');
});

test.each(wrongs)('run again when %s, it says to take it back', async (_, change) => {
  const one = await published();
  change(one.github);
  await expect(one.run()).rejects.toThrow(takeBack);
  expect(one.asked()).toBe(1);
  expect(one.github.done).toEqual([]);
});

test('run again without a build, it says that it is public and was not looked at', async () => {
  const one = await published();
  const build = throws(new BuildError('There is no build.'));
  await expect(one.run({ build })).rejects.toThrow(onlyTheLook);
});
