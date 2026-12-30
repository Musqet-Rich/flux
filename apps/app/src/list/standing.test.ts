import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import type { Judge } from './standing.ts';
import { standing } from './standing.ts';

const day = 24 * 60 * 60 * 1000;
const judge: Judge = { now: noon, settleAfter: 3, leads: new Set() };
const of = (more: Partial<SessionRow>, change: Partial<Judge> = {}): string =>
  standing(madeRow('one', more), { ...judge, ...change });

const needsYou = madeState({ run: 'needs_you', since: noon - 1000 });
const snoozed = { place: 'snoozed', until: noon + 1, turn: 'turn-1', at: noon - 2000 } as const;
const settled = { place: 'settled', turn: 'turn-1' } as const;
const old = noon - 3 * day;

test('what the box says of the run comes first', () => {
  expect(of({ state: null })).toBe('starting');
  expect(of({ state: madeState({ run: 'working' }), place: snoozed })).toBe('working');
  expect(of({ state: madeState({ run: 'waiting_for_account' }), place: settled })).toBe('waiting');
  expect(of({ state: madeState({ doing: 'move' }), place: settled })).toBe('moving');
  expect(of({ state: madeState({ doing: 'take' }) })).toBe('moving');
  expect(of({ state: needsYou })).toBe('needs_you');
  expect(of({})).toBe('finished');
});

test('a snooze lasts until its time, or until the session comes to need someone', () => {
  expect(of({ place: snoozed })).toBe('snoozed');
  expect(of({ place: snoozed }, { now: noon + 1 })).toBe('finished');
  expect(of({ place: snoozed, state: needsYou })).toBe('needs_you');
  const before = madeState({ run: 'needs_you', since: noon - 3000 });
  expect(of({ place: snoozed, state: before })).toBe('snoozed');
  const atOnce = madeState({ run: 'needs_you', since: snoozed.at });
  expect(of({ place: snoozed, state: atOnce })).toBe('snoozed');
});

test('settled by hand holds until another turn', () => {
  expect(of({ place: settled })).toBe('settled');
  expect(of({ place: { ...settled, turn: 'turn-0' } })).toBe('finished');
  expect(of({ place: { place: 'settled', turn: null }, state: madeState({ turn: null }) })).toBe(
    'settled',
  );
});

test('settled by hand shows again once it comes to need someone, but not if it did already', () => {
  const place = { ...settled, at: noon - 2000 };
  expect(of({ place, state: needsYou })).toBe('needs_you');
  expect(of({ place, state: madeState({ run: 'needs_you', since: noon - 3000 }) })).toBe('settled');
  expect(of({ place, state: madeState({ since: noon - 1000 }) })).toBe('settled');
});

test('a quiet one settles by itself, but not before its time and not if that is off', () => {
  expect(of({ active: old })).toBe('settled');
  expect(of({ active: old + 1 })).toBe('finished');
  expect(of({ active: old }, { settleAfter: 'off' })).toBe('finished');
  expect(of({ active: old, place: { place: 'normal', at: noon - 5 } })).toBe('finished');
});

test('what must not settle by itself does not', () => {
  const work = madeState({ background: [{ id: 'job', title: 'A server' }] });
  expect(of({ active: old, state: needsYou })).toBe('needs_you');
  expect(of({ active: old, seen: null })).toBe('finished');
  expect(of({ active: old, queued: 1 })).toBe('finished');
  expect(of({ active: old, state: work })).toBe('finished');
  expect(of({ active: old, reportsTo: 'director' })).toBe('finished');
  expect(of({ active: old, place: settled }, { director: idOf('one') })).toBe('finished');
});

test('one whose first turn is still to come is starting, and not over', () => {
  const state = madeState({ turn: null });
  expect(of({ state, queued: 1 })).toBe('starting');
  expect(of({ state: { ...state, doing: 'worktree' }, queued: 1 })).toBe('working');
  expect(of({ state, queued: 0 })).toBe('finished');
  expect(of({ queued: 1 })).toBe('finished');
  // Held ones wait for the operator.
  const held = madeState({ turn: null, run: 'needs_you', why: 'held' });
  expect(of({ state: held, queued: 1 })).toBe('needs_you');
  expect(of({ state, queued: 1, place: { place: 'settled', turn: null } })).toBe('settled');
});

test('one with a team may be the Director, so it does not settle while that is not known', () => {
  const leads = new Set([idOf('one')]);
  expect(of({ active: old }, { leads })).toBe('finished');
  expect(of({ active: old }, { leads, director: idOf('boss') })).toBe('settled');
  expect(of({ active: old }, { leads: new Set(['director']) })).toBe('finished');
});
