import { expect, test } from 'vitest';

import { box, made } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { idOf } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import { watched } from '../connection/watched.ts';
import type { Place } from '../page/place-address.ts';
import { openChat } from './open-chat.ts';
import type { Sought } from './sought.ts';
import { sought } from './sought.ts';

const log = `${box}.run1`;
const [one, two] = [idOf('one'), idOf('two')];

const world = () => {
  const seam = new HandSeam();
  const place = watched<Place>({ session: one, isChat: true });
  const chat = openChat(new Connection(seam, { version: '3.0.0' }), place);
  const looked = sought(chat);
  seam.line.hello();
  return { line: seam.line, place, looked };
};
const state = (looked: Sought): string | undefined => looked.now()?.state;

test('older messages are loaded until the one that is sought is there', () => {
  const { line, looked } = world();
  looked.to({ log, seq: 5 });
  // The chat itself is still on its way.
  expect(line.asked('session.page')).toHaveLength(1);
  line.page([made({ seq: 60 })], 60, true);
  // A box that knows how gives all back to there at once.
  const back = { before: { log, seq: 60 }, until: { log, seq: 5 } };
  expect(line.last('session.page').params).toMatchObject(back);
  line.page([made({ seq: 30 })], 60, true);
  expect(state(looked)).toBe('looking');
  line.page([made({ seq: 5 })], 60, true);
  expect(state(looked)).toBe('here');
  // No more than it takes.
  expect(line.asked('session.page')).toHaveLength(3);
});

test('a message of the operator is known by its id as well', () => {
  const { line, looked } = world();
  const body = { id: 'm1', turn: 't1', from: 'operator', text: 'x' };
  line.page([made({ seq: 5, kind: 'msg.user', body })], 60);
  looked.to({ log, seq: 5 });
  expect(looked.now()).toMatchObject({ state: 'here', message: 'm1' });
});

test('one that is not in the chat is gone, and one that cannot be loaded is said to be', () => {
  const { line, looked } = world();
  line.page([made({ seq: 60 })], 60, true);
  looked.to({ log, seq: 5 });
  line.refuse(line.last('session.page'), 'failed');
  expect(state(looked)).toBe('stuck');
  // Whoever asks again means it.
  looked.to({ log, seq: 5 });
  expect(state(looked)).toBe('looking');
  expect(looked.isGone({ log, seq: 5 })).toBe(false);
  line.page([made({ seq: 30 })], 60);
  expect(state(looked)).toBe('gone');
  looked.drop();
  expect([5, 30].map((seq) => looked.isGone({ log, seq }))).toEqual([true, false]);
});

test('it is let go with a word, and with the chat', () => {
  const { line, looked, place } = world();
  line.page([made({ seq: 60 })], 60, true);
  looked.to({ log, seq: 5 });
  looked.drop();
  line.page([made({ seq: 30 })], 60, true);
  expect(looked.now()).toBeUndefined();
  expect(line.asked('session.page')).toHaveLength(2);
  looked.to({ log, seq: 5 });
  place.set({ session: two, isChat: true });
  expect(looked.now()).toBeUndefined();
});
