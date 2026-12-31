import { assert, expect, test } from 'vitest';

import { BuildError } from '../build-error.ts';
import { NoAnswer } from './no-answer.ts';
import type { SigningOptions } from './sign-release.ts';
import type { PretendGitHub } from './test/pretend-github.ts';
import { signingTrial, type Trial } from './test/signing-trial.ts';

// The notes of a public release and the image that they name, through the whole signer.

const { onlyTheLook, published, takeBack, trial } = signingTrial;

const cutLine = (): never => {
  throw new NoAnswer('gh release did not work.');
};
const saidBy = ({ said }: Trial): string => said.join('\n');

const otherImage = `ghcr.io/flux/relay@sha256:${'b'.repeat(64)}`;

const isMoved =
  /The tag of the relay's image was moved[^]*Take only the image that its notes name/u;

test.each([
  ['is well', () => 'well'],
  ['was reported as failed', cutLine],
])('a tag of the image that is moved after a publishing that %s is said', async (_, then) => {
  const one = trial();
  const { image } = one.github.state;
  one.github.at('after publish', () => {
    one.github.state.image = otherImage;
    then();
  });
  await one.run();
  expect(saidBy(one)).toMatch(isMoved);
  expect(saidBy(one)).toContain(`It is at ${otherImage} now`);
  expect(one.said.at(-1)).toContain(`its notes name:\n  ${image}`);
});

test('an image pushed anew is said when it is run again, with the one of the notes', async () => {
  const one = await published();
  const { image } = one.github.state;
  one.github.state.image = otherImage;
  await one.run();
  expect(saidBy(one)).toContain(`The relay: ${image}`);
  expect(saidBy(one)).toMatch(isMoved);
});

const bad = (): Promise<string> => Promise.reject(new BuildError('another image'));
const lost = (): Promise<string> => Promise.reject(new NoAnswer('ghcr.io does not answer'));

// One answer for the image that has the tag, and one for the image that the notes name.
const finding =
  (ofTag: () => Promise<string>, ofNotes: () => Promise<string>): SigningOptions['image'] =>
  (_, digest) =>
    digest === undefined ? ofTag() : ofNotes();

test('a bad image under the tag does not make a release bad whose notes name a good one', async () => {
  const one = await published();
  const { image } = one.github.state;
  await one.run({ image: finding(bad, () => Promise.resolve(image)) });
  expect(saidBy(one)).toMatch(/is not good: another image[^]*Take only the image/u);
});

test('if the image that the notes name is bad, the release is to be taken back', async () => {
  const one = await published();
  const run = one.run({ image: finding(() => Promise.resolve(otherImage), bad) });
  await expect(run).rejects.toThrow(takeBack);
});

test('if the tag cannot be asked, it is not said to be moved', async () => {
  const one = await published();
  const { image } = one.github.state;
  const run = one.run({ image: finding(lost, () => Promise.resolve(image)) });
  await expect(run).rejects.toThrow(onlyTheLook);
});

const changeNotes = ({ state }: PretendGitHub, change: (notes: string) => string): void => {
  assert(state.words !== undefined);
  state.words = { ...state.words, notes: change(state.words.notes) };
};

const otherNotes: [string, (notes: string) => string][] = [
  ['name another image', (notes) => notes.replace(/sha256:a/u, 'sha256:b')],
  ['name one in another place', (notes) => notes.replace('ghcr.io', 'example.com')],
  ['name a second one', (notes) => `${notes}\n\nBetter: \`${otherImage}\``],
  ['have another hash of install.sh', (notes) => notes.replace(/(install\.sh: `)./u, '$1x')],
  ['name none', () => 'A release.'],
  ['are empty', () => ''],
];

test.each(otherNotes)('notes that %s right after publishing are noticed', async (_, change) => {
  const one = trial();
  one.github.at('after publish', () => {
    changeNotes(one.github, change);
  });
  await expect(one.run()).rejects.toThrow(takeBack);
});

test('notes that name another good image than the one that was compared are noticed', async () => {
  const one = trial();
  one.github.at('after publish', () => {
    const { image } = one.github.state;
    one.github.state.image = otherImage;
    changeNotes(one.github, (notes) => notes.replace(image, otherImage));
  });
  await expect(one.run()).rejects.toThrow(takeBack);
});

test.each(otherNotes)('notes that %s are noticed when it is run again', async (_, change) => {
  const one = await published();
  changeNotes(one.github, change);
  await expect(one.run()).rejects.toThrow(takeBack);
});
