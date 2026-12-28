import { clocks, pretendFluxd } from '@flux/pretend-fluxd';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { long, newSession, writtenLength } from '../../test/made-up.ts';
import { Connection } from './connection.ts';

// The app's side and the pretend fluxd together, as the page has them.

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const start = async (): Promise<{ connection: Connection; cut: () => void }> => {
  const box = pretendFluxd({ clock: clocks.real, pace: 400, delay: 5, partSize: 3000 });
  const connection = new Connection(box, { version: '3.0.0' });
  await vi.advanceTimersByTimeAsync(20);
  return { connection, cut: box.cut };
};

const opened = async (connection: Connection): Promise<string> => {
  const values = connection.ask('values.list', {});
  await vi.advanceTimersByTimeAsync(20);
  const open = newSession(connection, await values);
  await vi.advanceTimersByTimeAsync(50);
  return open();
};

test('opens a session, follows its turn through breaks, and ends with all of it once', async () => {
  const { connection, cut } = await start();
  const session = await opened(connection);
  const feed = connection.follow(session);
  const written = new Set<number>();
  feed.watch(() => {
    written.add(writtenLength(feed));
  });
  for (let round = 0; round < 8; round += 1) {
    vi.advanceTimersByTime(70 + round * 13);
    cut();
    vi.advanceTimersByTime(560);
  }
  vi.advanceTimersByTime(20_000);
  expect(written.size).toBeGreaterThan(5);

  const { entries, state, writing } = feed.now();
  expect(state).toBe('ready');
  expect(writing).toBeUndefined();
  expect(entries.map(({ kind }) => kind)).toEqual([
    'session.created',
    'session.state',
    'queue',
    'queue',
    'msg.user',
    'session.state',
    'msg.agent',
    'msg.agent',
    'turn.ended',
    'session.state',
  ]);
  connection.close();
});

test('a result that came while the line was down is learned after it', async () => {
  const { connection, cut } = await start();
  const session = await opened(connection);
  const args = { message: { text: 'More' }, mode: 'queue' } as const;
  const sent = connection.command('session.send', session, args);
  // The command is on its way there; its answer and result are not back yet.
  await vi.advanceTimersByTimeAsync(7);
  cut();
  expect(sent.now().state).toBe('sending');
  await vi.advanceTimersByTimeAsync(600);
  expect(sent.now().state).toBe('done');
  connection.close();
});

test('goes back through a long session page by page to its start', async () => {
  const { connection } = await start();
  const feed = connection.follow(long(connection.sessions.now()));
  await vi.advanceTimersByTimeAsync(20);
  for (let page = 0; page < 3; page += 1) {
    expect(feed.now().older).toBe(true);
    feed.loadOlder();
    vi.advanceTimersByTime(20);
  }
  const { entries, older } = feed.now();
  expect(older).toBe(false);
  expect(entries[0]?.kind).toBe('session.created');
  expect(entries.filter(({ kind }) => kind.startsWith('msg.'))).toHaveLength(180);
  connection.close();
});

test('a message queued long ago is there when the session is opened again, and can be changed', async () => {
  const { connection } = await start();
  const session = await opened(connection);
  const say = (text: string, mode: 'steer' | 'queue'): string =>
    connection.command('session.send', session, { message: { text }, mode }).id;
  const queued = say('Wait', 'queue');
  for (let at = 0; at < 60; at += 1) say(`Steer ${String(at)}`, 'steer');
  await vi.advanceTimersByTimeAsync(50);
  const feed = connection.follow(session);
  await vi.advanceTimersByTimeAsync(20);
  const waiting = (): unknown[] => feed.now().queue.map(({ id, message }) => [id, message?.text]);
  expect(feed.now().older).toBe(true);
  expect(waiting()).toEqual([[queued, 'Wait']]);
  connection.command('queue.edit', session, { message: queued, edited: { text: 'Better' } });
  await vi.advanceTimersByTimeAsync(20);
  expect(waiting()).toEqual([[queued, 'Better']]);
  const row = connection.sessions.now().sessions.find((one) => one.session === session);
  expect(row?.queued).toBe(1);
  connection.close();
});
