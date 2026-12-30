import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { idOf, madeRow } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import type { InboxPlaces } from './inbox-places.ts';
import { inboxPlaces } from './inbox-places.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const start = (): { seam: HandSeam; places: InboxPlaces; asked: () => unknown[] } => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  seam.line.hello();
  seam.line.live('session', madeRow('one'));
  return {
    seam,
    places: inboxPlaces(connection, { ahead: () => 0 }),
    asked: () => seam.line.asked('value.set').map(({ params }) => params),
  };
};
const saves = async ({ seam }: { seam: HandSeam }, stamp: number): Promise<void> => {
  seam.line.answer(seam.line.last('value.set'), { stamp });
  await vi.advanceTimersByTimeAsync(0);
};
const texts = ({ places }: { places: InboxPlaces }): string[] =>
  places.notices.now().map(({ text }) => text);

test('makes a session the Director with the stamp that was seen, once, and says so', async () => {
  const one = start();
  one.places.direct(idOf('one'), 4);
  one.places.direct(idOf('one'), 4);
  const body = { name: 'director', value: idOf('one') };
  expect(one.asked()).toEqual([{ kind: 'setting', body, stamp: 4 }]);
  expect(texts(one)).toEqual([]);
  await saves(one, 9);
  expect(texts(one)).toEqual(['“one” is the Director now.']);
});

test('what was seen counts, also if the one that is in force since was chosen here', async () => {
  const one = start();
  one.places.direct(idOf('one'), 4);
  await saves(one, 9);
  // As of a session that was begun before that, and is there only now.
  one.places.direct(idOf('late'), 4);
  expect(one.asked().at(-1)).toMatchObject({ stamp: 4 });
  one.seam.line.refuse(one.seam.line.last('value.set'), 'newer', '');
  await vi.advanceTimersByTimeAsync(0);
  expect(texts(one)).toContain(
    'The Director was not changed. It was changed somewhere else just now.',
  );
});

test('another choice while one is on its way is not made, and that is said', async () => {
  const one = start();
  one.places.direct(idOf('one'), 4);
  one.places.direct(null, 4);
  expect(one.asked()).toHaveLength(1);
  expect(texts(one)).toEqual([
    'The Director was not changed. The change before this one is still on its way.',
  ]);
  await saves(one, 9);
  one.places.direct(null, 9);
  await saves(one, 10);
  expect(texts(one)).toContain('There is no Director now.');
});

test.each([
  [
    'not_allowed',
    'The Director was not changed. This session reports to another one, so it cannot be the Director.',
  ],
  ['newer', 'The Director was not changed. It was changed somewhere else just now.'],
])('refused as %s it is said why, and it can be tried again', async (code, text) => {
  const one = start();
  one.places.direct(idOf('one'), 4);
  one.seam.line.refuse(
    one.seam.line.last('value.set'),
    code,
    'This session reports to another one, so it cannot be the Director.',
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(texts(one)).toEqual([text]);
  one.places.direct(idOf('one'), 5);
  expect(one.asked()).toHaveLength(2);
});
