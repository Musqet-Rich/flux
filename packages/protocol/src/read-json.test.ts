import { expect, test } from 'vitest';

import { limits } from './limits.ts';
import { readJson } from './read-json.ts';

const nested = (depth: number): string => '['.repeat(depth) + ']'.repeat(depth);

const read = (input: unknown, max = 1000): unknown => {
  const result = readJson(input, max);
  return result.ok ? result.value.data : result.refusal;
};

test('reads what JSON.stringify writes', () => {
  const value = {
    text: 'a "quoted" \\ back\\\\slash: {[ \u0000 \u{1F600}',
    list: [1, -2.5, 1e300, 5e-324, 0.30000000000000004, 2 ** 60, 2 ** 70, true, null],
    empty: [{}, [], ''],
  };
  expect(read(JSON.stringify(value))).toEqual(value);
  expect(read(' 7 ')).toBe(7);
  expect(read('"half \\ud800"')).toBe('half \uD800');
});

test('refuses what is not text', () => {
  expect([read(null), read(5), read(new Uint8Array(2))]).toEqual([
    'not_text',
    'not_text',
    'not_text',
  ]);
});

test('counts bytes, not characters', () => {
  expect(read('"abc"', 5)).toBe('abc');
  expect(read('"abcd"', 5)).toBe('too_long');
  expect(read('"\u20AC"', 5)).toBe('\u20AC');
  expect(read('"\u20ACa"', 5)).toBe('too_long');
});

test('refuses half a surrogate pair, which could not be stored as it came', () => {
  expect(read('"\uD800"')).toBe('bad_unicode');
});

test('refuses deep nesting before parsing it', () => {
  expect(read(nested(limits.depth))).toBeInstanceOf(Array);
  expect(read(nested(limits.depth + 1))).toBe('too_deep');
  expect(read('{"a":'.repeat(200_000), limits.frame)).toBe('too_deep');
  expect(read('[[],[],[]]')).toEqual([[], [], []]);
});

test('refuses a number that would change when written again', () => {
  for (const token of [
    '1e999',
    '-1e999',
    '1e-999',
    '12345678901234567890',
    '0.1234567890123456789',
  ]) {
    expect(read(`{"a":${token}}`)).toBe('bad_number');
  }
  expect(read('[0,-0,0.0,1.0,1E3,9007199254740991]')).toEqual([0, -0, 0, 1, 1000, 2 ** 53 - 1]);
});

test('refuses a name twice in one record, also when it is written differently', () => {
  expect(read('{"id":"a","id":"b"}')).toBe('duplicate_key');
  expect(read(String.raw`{"id":"a","\u0069d":"b"}`)).toBe('duplicate_key');
  expect(read('[{"a":{"b":1,"b":1}}]')).toBe('duplicate_key');
  expect(read('[{"a":1},{"a":1}]')).toEqual([{ a: 1 }, { a: 1 }]);
});

test('a __proto__ field is data and touches nothing', () => {
  const value = read('{"__proto__":{"admin":true}}');
  expect(Object.keys(value as object)).toEqual(['__proto__']);
  expect((value as { admin?: boolean }).admin).toBeUndefined();
  expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
  expect(read('{"__proto__":1,"__proto__":2}')).toBe('duplicate_key');
});

test('refuses broken JSON', () => {
  for (const text of [
    '',
    '{',
    '{"a":1',
    '"open',
    String.raw`"open\"`,
    'NaN',
    '01',
    '\uFEFF{}',
    '{}{}',
  ]) {
    expect(read(text)).toBe('bad_json');
  }
  expect([read('--'), read('1-2')]).toEqual(['bad_number', 'bad_number']);
});
