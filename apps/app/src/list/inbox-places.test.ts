import type { SessionRow } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import type { InboxPlaces } from './inbox-places.ts';
import { inboxPlaces } from './inbox-places.ts';
import { menuChoices } from './menu-choices.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const start = (leaves?: string): { seam: HandSeam; places: InboxPlaces } => {
  const seam = new HandSeam();
  seam.leaves = leaves;
  const connection = new Connection(seam, { version: '3.0.0' });
  return { seam, places: inboxPlaces(connection, { ahead: () => 500 }) };
};
const settle = async ({ seam }: { seam: HandSeam }, answer: () => void): Promise<void> => {
  expect(seam.line.asked('value.set')).not.toEqual([]);
  answer();
  await vi.advanceTimersByTimeAsync(0);
};
const asked = ({ line }: HandSeam): unknown => line.last('value.set').params;

test('settles with the stamp of the row, says so, and undoes it with the new stamp', async () => {
  const one = start();
  const { seam, places } = one;
  seam.line.hello();
  const place = { place: 'normal', at: 5 } as const;
  places.settle(madeRow('one', { place, stamps: { place: 7, title: 9 } }));
  const change = { kind: 'session.mark', session: idOf('one') };
  const body = { name: 'place', value: { place: 'settled', until: null, turn: 'turn-1' } };
  expect(asked(seam)).toEqual({ ...change, body, stamp: 7 });
  // Nothing is said before the box has answered.
  expect(places.notices.now()).toEqual([]);
  await settle(one, () => {
    seam.line.answer(seam.line.last('value.set'), { stamp: 8 });
  });
  expect(places.notices.now()[0]?.text).toBe('Settled');
  places.notices.now()[0]?.undo?.();
  // At once, so that it cannot be asked for twice.
  expect(places.notices.now()).toEqual([]);
  expect(asked(seam)).toEqual({ ...change, body: { name: 'place', value: place }, stamp: 8 });
  await settle(one, () => {
    seam.line.answer(seam.line.last('value.set'), { stamp: 9 });
  });
  expect(places.notices.now()).toEqual([{ text: 'Undone' }]);
  vi.advanceTimersByTime(5000);
  expect(places.notices.now()).toEqual([]);
});

test('says that nothing changed if the box refuses', async () => {
  const one = start();
  const { seam, places } = one;
  seam.line.hello();
  places.bringBack(madeRow('one'));
  expect(asked(seam)).toMatchObject({ stamp: null, body: { value: { place: 'normal' } } });
  await settle(one, () => {
    seam.line.refuse(seam.line.last('value.set'), 'newer');
  });
  expect(places.notices.now()[0]?.text).toBe(
    'Not changed. It was changed somewhere else just now.',
  );
  places.settle(madeRow('one'));
  await settle(one, () => {
    seam.line.refuse(seam.line.last('value.set'), 'failed');
  });
  expect(places.notices.now()[1]?.text).toBe('Not changed. The box said: failed.');
});

test('what the box does not allow is told in the words of the box', async () => {
  const one = start();
  const { seam, places } = one;
  seam.line.hello();
  places.settle(madeRow('one'));
  await settle(one, () => {
    seam.line.refuse(seam.line.last('value.set'), 'not_allowed', 'It has open Builders.');
  });
  expect(places.notices.now()[0]?.text).toBe('Not changed. It has open Builders.');
});

test('without a line it says that it waits, for as long as it does', async () => {
  const one = start();
  const { seam, places } = one;
  places.settle(madeRow('one'));
  vi.advanceTimersByTime(8000);
  expect(places.notices.now()[0]?.text).toBe('This is sent as soon as a box can be reached.');
  seam.line.hello();
  await settle(one, () => {
    seam.line.answer(seam.line.last('value.set'), { stamp: 1 });
  });
  expect(places.notices.now()[0]?.text).toBe('Settled');
  for (const notice of places.notices.now()) places.dismiss(notice);
  expect(places.notices.now()).toEqual([]);
});

test('the menu snoozes by the clock of the box, and offers the way back', () => {
  const { seam, places } = start();
  seam.line.hello();
  const row = madeRow('one');
  const labels = (standing: 'finished' | 'snoozed' | 'settled'): string[] =>
    menuChoices({ row, standing }, places, noon).map(({ label }) => label);
  expect(labels('finished')).toHaveLength(4);
  expect(labels('snoozed')).toEqual(['Bring back to inbox']);
  expect(labels('settled')).toEqual(['Bring back to inbox']);
  menuChoices({ row, standing: 'finished' }, places, noon)[1]?.choose();
  const value = { place: 'snoozed', until: noon + 3_600_500, turn: 'turn-1' };
  expect(asked(seam)).toMatchObject({ body: { value } });
});

const needsYou = madeState({ run: 'needs_you', since: noon - 1000 });
const until = noon + 60_000;

test.each([
  ['a snooze that was over', { place: 'snoozed', until, at: noon - 2000 }, needsYou, null],
  [
    'a snooze that held',
    { place: 'snoozed', until, at: noon },
    needsYou,
    { place: 'snoozed', until },
  ],
  ['one whose time had come', { place: 'snoozed', until: noon }, madeState(), null],
  ['settled, but it asked since', { place: 'settled', turn: 'turn-1', at: 1 }, needsYou, null],
] as const)('undo does not hide it again: %s', async (_name, place, state, expected) => {
  const one = start();
  const { seam, places } = one;
  seam.line.hello();
  places.settle(madeRow('one', { place, state }));
  await settle(one, () => {
    seam.line.answer(seam.line.last('value.set'), { stamp: 8 });
  });
  places.notices.now()[0]?.undo?.();
  expect(asked(seam)).toMatchObject({ body: { value: expected } });
});

// The list has a newer row than the menu that was opened.
const withNewer = (more: Partial<SessionRow>): ReturnType<typeof start> => {
  const one = start('sessions.list');
  one.seam.line.hello();
  const sessions = [madeRow('one', { stamps: { place: 4 }, ...more })];
  one.seam.line.answer(one.seam.line.last('sessions.list'), { sessions });
  return one;
};
const working = madeState({
  run: 'working',
  doing: 'turn',
  turn: { id: 't2', openedBy: 'message' },
});

test('puts away the session as it is now, and says if that waits for its turn to end', async () => {
  const one = withNewer({ state: working });
  const { seam, places } = one;
  places.settle(madeRow('one'));
  expect(asked(seam)).toMatchObject({ stamp: 4, body: { value: { turn: 't2' } } });
  await settle(one, () => {
    seam.line.answer(seam.line.last('value.set'), { stamp: 8 });
  });
  expect(places.notices.now()[0]?.text).toBe('Settles when it is done');
});

test('snoozes and brings back the session as it is now', () => {
  const { seam, places } = withNewer({ state: working });
  places.snooze(madeRow('one'), noon + 1000);
  const value = { place: 'snoozed', turn: 't2' };
  expect(asked(seam)).toMatchObject({ stamp: 4, body: { value } });
  places.bringBack(madeRow('one'));
  expect(asked(seam)).toMatchObject({ stamp: 4, body: { value: { place: 'normal', turn: 't2' } } });
});

test('undo looks at the session again: it may have come to need someone since', async () => {
  const place = { place: 'snoozed', until, at: noon - 2000 } as const;
  const one = withNewer({ place });
  const { seam, places } = one;
  places.bringBack(madeRow('one'));
  await settle(one, () => {
    seam.line.answer(seam.line.last('value.set'), { stamp: 8 });
  });
  seam.line.live('session', madeRow('one', { state: needsYou }));
  places.notices.now()[0]?.undo?.();
  expect(asked(seam)).toMatchObject({ stamp: 8, body: { value: null } });
});

test('deletes with the stamp in force, says so, and undoes it with the new one', async () => {
  const one = withNewer({ stamps: { deleted: 6 } });
  const { seam, places } = one;
  places.remove(madeRow('one'));
  const change = { kind: 'session.deleted', session: idOf('one') };
  expect(asked(seam)).toEqual({ ...change, body: { deleted: true }, stamp: 6 });
  expect(places.notices.now()).toEqual([]);
  await settle(one, () => {
    seam.line.answer(seam.line.last('value.set'), { stamp: 8 });
  });
  expect(places.notices.now()[0]?.text).toBe('Deleted');
  places.notices.now()[0]?.undo?.();
  expect(asked(seam)).toEqual({ ...change, body: { deleted: false }, stamp: 8 });
  await settle(one, () => {
    seam.line.answer(seam.line.last('value.set'), { stamp: 9 });
  });
  expect(places.notices.now()).toEqual([{ text: 'Brought back' }]);
});

test('brings back what was deleted, and says nothing good if the box refuses', async () => {
  const one = withNewer({ deleted: noon, stamps: { deleted: 6 } });
  const { seam, places } = one;
  places.restore(madeRow('one'));
  expect(asked(seam)).toMatchObject({ body: { deleted: false }, stamp: 6 });
  await settle(one, () => {
    seam.line.refuse(seam.line.last('value.set'), 'newer');
  });
  expect(places.notices.now().map(({ text }) => text)).toEqual([
    'Not changed. It was changed somewhere else just now.',
  ]);
});
