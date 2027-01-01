import { assert, expect, test } from 'vitest';

import { NoAnswer } from './no-answer.ts';
import { signingTrial, type Trial } from './test/signing-trial.ts';

// The notes in the draft, right before it is published: once it is out they have to be word for word
// what was written, so whatever GitHub makes of them has to show before.

const { trial } = signingTrial;

const cutLine = (): never => {
  throw new NoAnswer('gh release did not work.');
};

const keepsAs = ({ github }: Trial, change: (notes: string) => string): void => {
  github.at('after describe', () => {
    assert(github.state.words !== undefined);
    github.state.words = { ...github.state.words, notes: change(github.state.words.notes) };
  });
};

const isDraft = ({ github }: Trial): void => {
  expect(github.done).not.toContain('publish');
  expect(github.state.releases).toEqual([{ draft: true, prerelease: true }]);
};

test.each<[string, (notes: string) => string, RegExp]>([
  ['one sign', (notes) => notes.replace('One thing', 'One  thing'), /line 5 on:\n.*- One thing\./u],
  ['the ends of lines', (notes) => notes.replaceAll('\n', '\r\n'), /from line 1 on/u],
  ['the last line', (notes) => notes.slice(0, notes.lastIndexOf('\n')), /here: {3}The relay: /u],
  ['a line more', (notes) => `${notes}\nmore`, /GitHub: more/u],
  ['nothing', () => '', /from line 1 on/u],
])('if GitHub keeps them otherwise (%s), nothing is published', async (_, change, words) => {
  const one = trial();
  keepsAs(one, change);
  await expect(one.run()).rejects.toThrow(words);
  await expect(one.run()).rejects.toThrow('This run has published nothing. Run the same command');
  isDraft(one);
});

test('after that it can be run again, and the key is not asked for twice', async () => {
  const one = trial();
  keepsAs(one, () => 'x');
  await expect(one.run()).rejects.toThrow('GitHub has other notes');
  keepsAs(one, (notes) => notes);
  await one.run();
  expect(one.asked()).toBe(1);
  expect(one.github.done).toEqual(['upload', 'describe', 'describe', 'publish']);
});

test.each(['before describe', 'after describe', 'before publish'] as const)(
  'killed %s, it goes on from there when it is run again',
  async (moment) => {
    const one = trial();
    one.github.at(moment, cutLine);
    await expect(one.run()).rejects.toThrow(/nothing/u);
    isDraft(one);
    one.github.at(moment, () => 'well');
    await one.run();
    expect(one.asked()).toBe(1);
    expect(one.github.done.at(-1)).toBe('publish');
    expect(one.said.join('\n')).toContain('is published as a prerelease');
  },
);

test('a draft whose notes cannot be read back is not published', async () => {
  const one = trial();
  await expect(one.run({ github: { ...one.github, notes: cutLine } })).rejects.toThrow(
    /gh release did not work\.\nThe notes are not known to be in the draft/u,
  );
  isDraft(one);
});

test('one that somebody has published by then keeps the notes that it has', async () => {
  const one = trial();
  one.github.at('after upload', () => {
    one.github.state.releases = [{ draft: false, prerelease: true }];
  });
  await expect(one.run()).rejects.toThrow('published already');
  expect(one.github.done).toEqual(['upload']);
});
