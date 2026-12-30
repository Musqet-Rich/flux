import { expect, test } from 'vitest';

import { searchText } from './search-text.ts';

const { words, partsIn } = searchText;

// What is marked in the text.
const marked = (text: string, typed: string): string[] | undefined =>
  partsIn(text, words(typed))?.map(({ at, length }) => text.slice(at, at + length));

test('what is typed is words, and nothing else', () => {
  expect(words('"relay* -NEAR(one, two)^ OR {a}:b')).toEqual([
    'relay',
    'near',
    'one',
    'two',
    'or',
    'a',
    'b',
  ]);
  expect(words('"')).toEqual([]);
  expect(words(' * - \' " ( \0 🙂')).toEqual([]);
  expect(words('one One ONE')).toEqual(['one']);
  expect(words('x'.repeat(1000))).toEqual(['x'.repeat(64)]);
  expect(words(Array.from({ length: 100 }, (_, at) => `w${String(at)}`).join(' '))).toHaveLength(
    16,
  );
});

test.each([
  ['Creme brulee', 'CRÈME', ['Creme']],
  ['Crème brûlée', 'creme brul', ['Crème', 'brûl']],
  ['Cre\u0300me', 'crème', ['Cre\u0300me']],
  ['die Straße', 'strasse', ['Straße']],
  ['STRASSE', 'straße', ['STRASSE']],
  ['ΟΔΟΣ οδος', 'οδοσ', ['ΟΔΟΣ', 'οδος']],
  ['İstanbul', 'istanbul', ['İstanbul']],
  ['ﬁle ｆｉｌｅ', 'file', ['ﬁle', 'ｆｉｌｅ']],
  ['한국어 검색', '검', ['검']],
  ['a relay, relays and a delay', 'relay', ['relay', 'relay']],
  ['foo_bar', 'bar', ['bar']],
  ['😀relay', 'relay', ['relay']],
])('in "%s", "%s" is found', (text, typed, found) => {
  expect(marked(text, typed)).toEqual(found);
});

test('a word is found where one begins, and all of them have to be there', () => {
  expect(marked('a delayed relay', 'layed')).toBeUndefined();
  expect(marked('the relay is up', 'relay down')).toBeUndefined();
  expect(marked('the relay is up', '')).toBeUndefined();
});

test('without spaces between words, anywhere', () => {
  expect(marked('東京都に行く', '京都')).toEqual(['京都']);
  expect(marked('東京都に行く', '京東')).toBeUndefined();
  expect(marked('会议在三点', '三')).toEqual(['三']);
  expect(marked('ガイドを読む', 'カイト')).toEqual(['ガイド']);
  expect(marked('Fluxの検索', 'flux 検索')).toEqual(['Flux', '検索']);
  expect(marked('東京abc', 'ab')).toEqual(['ab']);
});

test('places do not lie over each other, and there are not too many', () => {
  expect(partsIn('relay', words('relay re'))).toEqual([{ at: 0, length: 5 }]);
  expect(partsIn('a '.repeat(1000), ['a'])).toHaveLength(20);
});

test('all runs of a text, each once', () => {
  expect(searchText.runsOf('One, one; two 東京 2')).toEqual(['one', 'two', '東京', '2']);
});
