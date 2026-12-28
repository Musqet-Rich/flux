import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { idOf, madeRow, noon } from '../../test/made-row.ts';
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

const start = (): { seam: HandSeam; places: InboxPlaces } => {
  const seam = new HandSeam();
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
  expect(places.notice.now()).toBeNull();
  await settle(one, () => {
    seam.line.answer(seam.line.last('value.set'), { stamp: 8 });
  });
  expect(places.notice.now()?.text).toBe('Settled');
  places.notice.now()?.undo?.();
  expect(asked(seam)).toEqual({ ...change, body: { name: 'place', value: place }, stamp: 8 });
  await settle(one, () => {
    seam.line.answer(seam.line.last('value.set'), { stamp: 9 });
  });
  expect(places.notice.now()).toEqual({ text: 'Undone' });
  vi.advanceTimersByTime(5000);
  expect(places.notice.now()).toBeNull();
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
  expect(places.notice.now()?.text).toBe('Not changed. It was changed somewhere else just now.');
  places.settle(madeRow('one'));
  await settle(one, () => {
    seam.line.refuse(seam.line.last('value.set'), 'failed');
  });
  expect(places.notice.now()).toEqual({ text: 'Not changed. The box said: failed.' });
});

test('without a line it says that it waits, for as long as it does', async () => {
  const one = start();
  const { seam, places } = one;
  places.settle(madeRow('one'));
  vi.advanceTimersByTime(8000);
  expect(places.notice.now()?.text).toBe('This is sent as soon as a box can be reached.');
  seam.line.hello();
  await settle(one, () => {
    seam.line.answer(seam.line.last('value.set'), { stamp: 1 });
  });
  expect(places.notice.now()?.text).toBe('Settled');
  places.dismiss();
  expect(places.notice.now()).toBeNull();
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
