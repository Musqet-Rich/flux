import { expect, test } from 'vitest';

import { splitLines } from './split-lines.ts';

// An agent's stdout as it arrives: chunks cut anywhere, a line's end in a later chunk or never.

const feed = (chunks: Buffer[], end = false): string[] => {
  const lines: string[] = [];
  const splitter = splitLines((line) => void lines.push(line));
  for (const chunk of chunks) splitter.write(chunk);
  if (end) splitter.end();
  return lines;
};

test('a CR before the LF is dropped', () => {
  expect(feed([Buffer.from('{"a":1}\r\n{"b":2}\n')])).toEqual(['{"a":1}', '{"b":2}']);
});

test('blank lines are skipped', () => {
  expect(feed([Buffer.from('\n  \r\n{"a":1}\n\n')])).toEqual(['{"a":1}']);
});

test('a line cut across chunks arrives whole, a multi-byte character too', () => {
  const bytes = Buffer.from('{"t":"é"}\n');
  const cut = bytes.indexOf(0xa9);
  expect(feed([bytes.subarray(0, cut), bytes.subarray(cut)])).toEqual(['{"t":"é"}']);
});

test('U+2028 and U+2029 inside a line do not split it', () => {
  const line = '{"t":"a b c"}';
  expect(feed([Buffer.from(`${line}\n`)])).toEqual([line]);
});

test('a last line with no LF is held until the stream ends, then handed on', () => {
  const chunks = [Buffer.from('{"a":1}\n{"b":2}\r')];
  expect(feed(chunks)).toEqual(['{"a":1}']);
  expect(feed(chunks, true)).toEqual(['{"a":1}', '{"b":2}']);
});

test('the end hands on nothing when the stream ended on a LF or on blanks', () => {
  expect(feed([Buffer.from('{"a":1}\n  ')], true)).toEqual(['{"a":1}']);
});
