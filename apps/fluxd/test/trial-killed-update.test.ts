import type { BoxUpdate } from '@flux/protocol';
import { expect, test } from 'vitest';

import { trialKilledUpdate } from './trial-killed-update.ts';

const said = (state: BoxUpdate['state'], version?: string, time = 5) => ({
  body: { state, version },
  time,
});
const inForce = { version: '3.0.1', went: undefined, before: '3.0.0' };

test.each(['looking', 'loading', 'waiting', 'restarting'] as const)(
  'one that was %s at the kill came to nothing, and it has to say so',
  (state) => {
    const left = said(state, '3.0.2');
    expect(trialKilledUpdate(left, said('failed', '3.0.2'), inForce)).toEqual([]);
    for (const now of [left, said('failed', '3.0.1'), said('updated', '3.0.2'), undefined])
      expect(trialKilledUpdate(left, now, inForce)).toEqual([
        expect.stringContaining(`killed while an update was ${state}, it says`),
      ]);
  },
);

test('one whose version runs now was done', () => {
  const left = said('waiting', '3.0.1');
  expect(trialKilledUpdate(left, said('updated', '3.0.1'), inForce)).toEqual([]);
  expect(trialKilledUpdate(left, said('failed', '3.0.1'), inForce)).toHaveLength(1);
});

test('the one that was gone back from can be tried again', () => {
  const back = { version: '3.0.0', went: { from: '3.0.1', since: 5 }, before: undefined };
  const says = (time: number, state: BoxUpdate['state']): unknown =>
    trialKilledUpdate(said('loading', '3.0.1', time), said(state, '3.0.1'), back);
  expect(says(5, 'taken_back')).toEqual([]);
  expect(says(6, 'failed')).toEqual([]);
  expect(says(6, 'taken_back')).toHaveLength(1);
});

test('where none was under way there is nothing to say', () => {
  for (const left of [undefined, said('updated', '3.0.1'), said('failed', '3.0.2')])
    expect(trialKilledUpdate(left, left, inForce)).toBeUndefined();
});
