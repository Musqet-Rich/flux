import { searchText } from '@flux/protocol';

// What the index holds of a text, and how it is asked (1-log, 2.4). The index takes every sign that is
// not a plain letter or number for a space, or for a sign of its own language, so it only ever gets
// words from here.

// Of a longer word only this much is told apart. What is found is looked at again in the text itself.
const longest = 32;

const cut = (word: string): string =>
  word.length <= longest ? word : word.slice(0, longest).replace(/[\uD800-\uDBFF]$/u, '');

// Without spaces nobody knows where a word begins, so each letter counts, with the one after it.
const pairs = (run: string): string[] => {
  const letters = Array.from(run);
  return letters.map((letter, at) => `${letter}${letters[at + 1] ?? ''}`);
};

const ofText = (text: string): string =>
  [
    ...new Set(
      searchText
        .runsOf(text)
        .flatMap((run) => (searchText.isAnywhere(run) ? pairs(run) : [cut(run)])),
    ),
  ].join(' ');

// All of them have to be there. The last letter of a run stands alone, and may be the start of a pair.
const ofWord = (word: string): string[] => {
  if (!searchText.isAnywhere(word)) return [`"${cut(word)}"*`];
  const all = pairs(word);
  return all.length === 1
    ? all.map((one) => `"${one}"*`)
    : all.slice(0, -1).map((one) => `"${one}"`);
};

const question = (words: readonly string[]): string =>
  [...new Set(words.flatMap((word) => ofWord(word)))].join(' AND ');

export const indexWords: { ofText: typeof ofText; question: typeof question } = {
  ofText,
  question,
};
