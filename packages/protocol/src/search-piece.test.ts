import { expect, test } from 'vitest';

import { searchPiece } from './search-piece.ts';
import { searchText } from './search-text.ts';

const of = (text: string, typed: string): ReturnType<typeof searchPiece> =>
  searchPiece(text, searchText.partsIn(text, searchText.words(typed)) ?? []);

const marked = ({ text, found }: ReturnType<typeof searchPiece>): string[] =>
  found.map(({ at, length }) => text.slice(at, at + length));

test('a short text is whole, and its line ends are spaces', () => {
  const piece = of('The relay\r\nis up\0', 'up relay');
  expect(piece.text).toBe('The relay  is up ');
  expect(marked(piece)).toEqual(['relay', 'up']);
});

test('of a long one it is the piece around the first word that was found', () => {
  const piece = of(`${'word '.repeat(100)}the relay is up ${'word '.repeat(100)}relay`, 'relay');
  expect(piece.text).toMatch(/^…word .*the relay is up word .*…$/u);
  expect(piece.text.length).toBeLessThanOrEqual(202);
  expect(marked(piece)).toEqual(['relay']);
});

test('no letter is cut in two', () => {
  const smile = '😀'.repeat(300);
  const piece = of(`a${smile}relay${smile}`, 'relay');
  expect(piece.text.isWellFormed()).toBe(true);
  expect(marked(piece)).toEqual(['relay']);
  const long = of('x'.repeat(500), 'xx');
  expect(long.found).toEqual([{ at: 0, length: 2 }]);
  expect(long.text).toHaveLength(201);
});
