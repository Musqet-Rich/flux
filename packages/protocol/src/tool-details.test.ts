import { expect, test } from 'vitest';

import type { ToolDetail } from './tool-details.ts';
import { toolDetails } from './tool-details.ts';

const one: ToolDetail = { id: 'toolu_01', name: 'Bash', title: 'ls', state: 'done' };

test.each([
  ['none', []],
  ['one of each state', [one, { ...one, state: 'running' }, { ...one, state: 'failed' }]],
  ['a title with nothing in it', [{ ...one, title: '' }]],
  ['a field of a later 3.x', [{ ...one, took: 12 }]],
])('reads %s', (_, tools) => {
  expect(toolDetails.read(JSON.stringify(tools))).toEqual({ ok: true, value: tools });
});

test.each([
  ['no list', one],
  ['something else in the list', [one, 'ls']],
  ['an id that is none', [{ ...one, id: 'a b' }]],
  ['no name', [{ ...one, name: '' }]],
  ['a name that is too long', [{ ...one, name: 'x'.repeat(301) }]],
  ['no title', [{ ...one, title: undefined }]],
  ['a state that 3.0 has not', [{ ...one, state: 'paused' }]],
])('refuses %s', (_, tools) => {
  expect(toolDetails.read(JSON.stringify(tools))).toEqual({ ok: false, refusal: 'bad_shape' });
});

test('refuses what is no JSON', () => {
  expect(toolDetails.read('[')).toEqual({ ok: false, refusal: 'bad_json' });
});

// A control character takes six bytes in JSON, more than any other.
test('as many as a box lists can be read, with the longest names and titles', () => {
  const long = {
    ...one,
    id: 'x'.repeat(64),
    name: '\u0001'.repeat(300),
    title: '\u0001'.repeat(200),
  };
  const text = JSON.stringify(Array.from({ length: toolDetails.most }, () => long));
  expect(toolDetails.read(text).ok).toBe(true);
  expect(toolDetails.read(`${text}${' '.repeat(16_777_216)}`)).toEqual({
    ok: false,
    refusal: 'too_long',
  });
});
