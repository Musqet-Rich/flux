import { expect, test } from 'vitest';

import { entry } from './entry.ts';
import type { KnownEntry } from './entry-kinds.ts';
import { entryKinds } from './entry-kinds.ts';
import { fluxItem } from './flux-item.ts';
import golden from './golden/entry-kinds.json' with { type: 'json' };
import type { QueueItem } from './session-bodies.ts';

const { isOfItsWork, isOfUpdate, isWritten } = fluxItem;

test.each([
  ['carry_on', true],
  ['worktree', true],
  ['wake', false],
  ['pull_request', false],
  ['reports_read', false],
  ['update', false],
  // From a later 3.x.
  ['weather', false],
])('an item that is a %s', (what, is) => {
  expect(isOfItsWork({ from: 'flux', what })).toBe(is);
});

test('one from before items said what they are was always about its work', () => {
  expect(isOfItsWork({ from: 'flux' })).toBe(true);
  expect(isOfItsWork({ from: 'flux', what: null })).toBe(true);
});

test('what anybody but Flux wrote never is, whatever it says', () => {
  const session = 'session:boxB-boxB_boxB-boxB_02-s7';
  expect(isOfItsWork({ from: 'operator' })).toBe(false);
  expect(isOfItsWork({ from: 'operator', what: 'carry_on' })).toBe(false);
  expect(isOfItsWork({ from: session, what: 'carry_on' })).toBe(false);
});

test('only what Flux itself says of an update is of one', () => {
  expect(isOfUpdate({ from: 'flux', what: 'update' })).toBe(true);
  expect(isOfUpdate({ from: 'flux', what: 'wake' })).toBe(false);
  expect(isOfUpdate({ from: 'operator', what: 'update' })).toBe(false);
});

test('only what the operator or a manager sent was written by somebody', () => {
  expect(isWritten({ from: 'operator' })).toBe(true);
  expect(isWritten({ from: 'session:boxB-boxB_boxB-boxB_02-s7' })).toBe(true);
  expect(isWritten({ from: 'flux' })).toBe(false);
});

const itemCalled = (name: string): QueueItem => {
  const read = entry.read(golden.values.find((one) => one.name === name)?.text ?? '');
  const one = read.ok && read.value.type === 'entry' ? read.value : undefined;
  expect(one && entryKinds.understands(one)).toBe(true);
  return (one as KnownEntry & { kind: 'queue' }).body;
};

test('the examples read as they are meant', () => {
  const names = [
    'Flux tells it to carry on',
    'Flux tells it to carry on, from before items said what they are',
    'Flux tells it where its worktree is',
    'Flux tells it that its pull request has passed',
    'reports that a manager read itself, without a text',
    'future: something else from Flux',
  ];
  expect(names.map((name) => isOfItsWork(itemCalled(name)))).toEqual([
    true,
    true,
    true,
    false,
    false,
    false,
  ]);
});
