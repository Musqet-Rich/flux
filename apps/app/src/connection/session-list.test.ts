import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, other, session } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { Connection } from './connection.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const start = (): { seam: HandSeam; connection: Connection; titles: () => string[] } => {
  const seam = new HandSeam();
  seam.leaves = 'sessions.list';
  const connection = new Connection(seam, { version: '3.0.0' });
  const titles = (): string[] => connection.sessions.now().sessions.map(({ title }) => title);
  seam.line.hello();
  return { seam, connection, titles };
};

const row = (id: string, title: string): object => ({
  session: id,
  agent: 'claude',
  title,
  owner: box,
  term: 1,
  queued: 0,
  active: 1,
});

const answer = (seam: HandSeam, ...sessions: object[]): void => {
  seam.line.answer(seam.line.last('sessions.list'), { sessions });
};

const reconnect = (seam: HandSeam): void => {
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  seam.line.hello();
};

test('asks for the list, then puts each changed row in its place and new ones at the end', () => {
  const { seam, connection, titles } = start();
  expect(connection.sessions.now()).toEqual({ state: 'loading', sessions: [], leftOut: 0 });
  // From before the list was put together.
  seam.line.live('session', row(session, 'Too early'));
  expect(titles()).toEqual([]);
  answer(seam, row(session, 'One'), row(other, 'Two'));
  expect(connection.sessions.now().state).toBe('ready');
  seam.line.live('session', row(session, 'Better'));
  seam.line.live('session', row(`${box}-three`, 'Three'));
  seam.line.live('session', { session, title: 7 });
  expect(titles()).toEqual(['Better', 'Two', 'Three']);
});

test('leaves out only the rows that make no sense, and says how many', () => {
  const { seam, connection, titles } = start();
  answer(seam, row(session, 'One'), { session, title: 7 }, row(other, 'Two'));
  expect(titles()).toEqual(['One', 'Two']);
  expect(connection.sessions.now()).toMatchObject({ state: 'ready', leftOut: 1 });
  reconnect(seam);
  expect(connection.sessions.now()).toMatchObject({ state: 'catching_up', leftOut: 1 });
  answer(seam, row(session, 'One'));
  expect(connection.sessions.now()).toMatchObject({ state: 'ready', leftOut: 0 });
});

test('a good row takes its session off those left out, and a bad one leaves what there was', () => {
  const { seam, connection, titles } = start();
  const leftOut = (): number => connection.sessions.now().leftOut;
  // Of one of them nobody can say which it is.
  answer(seam, row(session, 'One'), { session: other, title: 7 }, { title: 7 }, { session: 'x' });
  expect(leftOut()).toBe(3);
  // Not the id of any session, so it could never be taken off again.
  seam.line.live('session', { session: 'y', title: 7 });
  expect(leftOut()).toBe(3);
  seam.line.live('session', row(other, 'Two'));
  expect(titles()).toEqual(['One', 'Two']);
  expect(leftOut()).toBe(2);
  const bad = { ...row(session, 'Better'), owner: 7 };
  seam.line.live('session', bad);
  seam.line.live('session', bad);
  expect(titles()).toEqual(['One', 'Two']);
  expect(leftOut()).toBe(3);
  seam.line.live('session', row(session, 'Better'));
  expect(titles()).toEqual(['Better', 'Two']);
  expect(leftOut()).toBe(2);
  // It asks for no new list, or a box that keeps sending a bad row would send it each time.
  expect(seam.line.asked('sessions.list')).toHaveLength(1);
  // What is in the answer is newer.
  reconnect(seam);
  seam.line.live('session', bad);
  answer(seam, row(session, 'One'));
  expect(leftOut()).toBe(0);
});

test('what is no row of any session changes nothing', () => {
  const { seam, connection } = start();
  answer(seam, row(session, 'One'));
  const before = connection.sessions.now();
  for (const data of [null, 'row', { session: 7 }]) seam.line.live('session', data);
  expect(connection.sessions.now()).toBe(before);
});

test('an answer that is no list is a bad one', () => {
  const { seam, connection } = start();
  seam.line.answer(seam.line.last('sessions.list'), { sessions: 'none' });
  expect(connection.sessions.now()).toMatchObject({ state: 'failed', code: 'bad_answer' });
});

test('after a break it asks again, shows the old one meanwhile, and takes no rows into that', () => {
  const { seam, connection, titles } = start();
  answer(seam, row(session, 'One'), row(other, 'Two'));
  reconnect(seam);
  expect(connection.sessions.now().state).toBe('catching_up');
  seam.line.live('session', row(session, 'Not yet'));
  expect(titles()).toEqual(['One', 'Two']);
  // One that was deleted long ago is not in it any more.
  answer(seam, row(session, 'Later'));
  expect(titles()).toEqual(['Later']);
  expect(connection.sessions.now().state).toBe('ready');
});

test('asks once on each line, also when the last one broke before the answer', () => {
  const { seam, titles } = start();
  reconnect(seam);
  expect(seam.line.asked('sessions.list')).toHaveLength(1);
  answer(seam, row(session, 'One'));
  expect(titles()).toEqual(['One']);
  reconnect(seam);
  expect(seam.line.asked('sessions.list')).toHaveLength(1);
});

test('asks again if there is no answer, and says so if it is refused, until the next line', () => {
  const { seam, connection, titles } = start();
  vi.advanceTimersByTime(15_000);
  expect(seam.line.asked('sessions.list')).toHaveLength(2);
  seam.line.refuse(seam.line.last('sessions.list'), 'failed');
  expect(connection.sessions.now()).toMatchObject({ state: 'failed', code: 'failed' });
  reconnect(seam);
  answer(seam, row(session, 'One'));
  expect(connection.sessions.now()).not.toHaveProperty('code');
  expect(titles()).toEqual(['One']);
});

test('once the connection is closed it says so, and keeps what is on screen', () => {
  const { seam, connection, titles } = start();
  answer(seam, row(session, 'One'));
  connection.close();
  expect(connection.sessions.now()).toMatchObject({ state: 'failed', code: 'closed' });
  expect(titles()).toEqual(['One']);
});

const day = 24 * 60 * 60 * 1000;

test('left open, it asks again once a day, and takes no rows in until the answer is there', () => {
  const { seam, connection, titles } = start();
  answer(seam, row(session, 'One'));
  vi.advanceTimersByTime(day - 1);
  expect(seam.line.asked('sessions.list')).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(seam.line.asked('sessions.list')).toHaveLength(2);
  expect(connection.sessions.now().state).toBe('ready');
  seam.line.live('session', row(session, 'Older than the answer'));
  expect(titles()).toEqual(['One']);
  answer(seam, row(session, 'Today'));
  expect(titles()).toEqual(['Today']);
  vi.advanceTimersByTime(day);
  expect(seam.line.asked('sessions.list')).toHaveLength(3);
});

test('a break starts the day anew, and no line means no question', () => {
  const { seam, connection } = start();
  answer(seam);
  vi.advanceTimersByTime(day / 2);
  reconnect(seam);
  answer(seam);
  vi.advanceTimersByTime(day - 1);
  expect(seam.line.asked('sessions.list')).toHaveLength(1);
  connection.close();
  expect(vi.getTimerCount()).toBe(0);
});

test('after a refusal rows are still taken, it still says failed, and asks again after 30 seconds', () => {
  const { seam, connection, titles } = start();
  answer(seam, row(session, 'One'));
  vi.advanceTimersByTime(day);
  seam.line.refuse(seam.line.last('sessions.list'), 'failed');
  seam.line.live('session', row(session, 'Held back'));
  expect(titles()).toEqual(['Held back']);
  expect(connection.sessions.now()).toMatchObject({ state: 'failed', code: 'failed' });
  vi.advanceTimersByTime(29_999);
  expect(seam.line.asked('sessions.list')).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(seam.line.asked('sessions.list')).toHaveLength(3);
});

test('a break changes nothing about a list that never came, or was refused', () => {
  const { seam, connection } = start();
  seam.line.events.closed();
  expect(connection.sessions.now().state).toBe('loading');
  vi.advanceTimersByTime(500);
  seam.line.hello();
  seam.line.refuse(seam.line.last('sessions.list'), 'failed');
  seam.line.events.closed();
  expect(connection.sessions.now()).toMatchObject({ state: 'failed', code: 'failed' });
  // Only the next try for a line is left.
  expect(vi.getTimerCount()).toBe(1);
});

test('a row that the list lacks stays over a new list, until it is in one', () => {
  const { seam, connection } = start();
  const titled = (): unknown[] =>
    connection.sessions.now().sessions.map(({ title, unlisted }) => [title, unlisted]);
  // It may come while the list is on its way: that will not have it.
  seam.line.live('session', { ...row(other, 'Old'), unlisted: true });
  answer(seam, row(session, 'One'));
  expect(titled()).toEqual([
    ['One', undefined],
    ['Old', true],
  ]);
  reconnect(seam);
  answer(seam, row(other, 'Back'), row(session, 'One'));
  expect(titled()).toEqual([
    ['Back', undefined],
    ['One', undefined],
  ]);
});
