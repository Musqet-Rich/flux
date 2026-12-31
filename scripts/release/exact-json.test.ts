import { expect, test } from 'vitest';

import { exactJson } from './exact-json.ts';

const read = (text: string): unknown => exactJson(Buffer.from(text), 'This');

test('it reads JSON on one line or with two spaces, with the signs that Docker writes so', () => {
  expect(read('{"a":[1,"\\u003c\\u003e\\u0026\\u2028\\u2029"]}')).toEqual({
    a: [1, '<>&\u2028\u2029'],
  });
  expect(read('{\n  "a": 1\n}')).toEqual({ a: 1 });
});

test.each([
  '{"a":1,"a":1}',
  '{"a":">"}',
  '{"\\u0061":1}',
  '{"a": 1}',
  '{"a":1.0}',
  '{"a":1}\n',
  '\uFEFF{"a":1}',
  '{"a":1',
  '',
])('%j is refused', (text) => {
  expect(() => read(text)).toThrow('This is not JSON as Docker writes it.');
});

const indented = (spaces: number): Buffer =>
  Buffer.from(JSON.stringify({ a: 1 }, undefined, spaces));

test('only the indents that are asked for will do', () => {
  expect(exactJson(indented(3), 'This', [3])).toEqual({ a: 1 });
  expect(() => exactJson(indented(3), 'This')).toThrow('This is not JSON');
  expect(() => exactJson(indented(2), 'This', [3])).toThrow('This is not JSON');
});

test('bytes that are no text are refused', () => {
  const bytes = Buffer.from('{"a":"x"}');
  bytes[6] = 0xff;
  expect(() => exactJson(bytes, 'This')).toThrow('This is not JSON');
});

test('the refusal says where it is written in another way, and nothing of it that a screen obeys', () => {
  expect(() => read('{"a":[1,2, 3]}')).toThrow(
    `This is not JSON as Docker writes it. At sign 10 it has "{\\"a\\":[1,2, 3]}", and not "{\\"a\\":[1,2,3]}".`,
  );
  expect(() => exactJson(indented(2), 'This', [0, 3])).toThrow('At sign 4 it has');
  expect(() => read('{"a":"\\u001b[2J"} ')).toThrow(String.raw`\\u001b[2J`);
});
