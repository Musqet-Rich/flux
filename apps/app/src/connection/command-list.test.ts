import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { result, session } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import type { SentCommand } from './commander.ts';
import { Connection } from './connection.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const start = (): {
  seam: HandSeam;
  connection: Connection;
  say: (text: string) => SentCommand;
  states: () => string[];
} => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  seam.line.hello();
  const say = (text: string): SentCommand =>
    connection.command('session.send', session, { message: { text }, mode: 'queue' });
  const states = (): string[] => connection.commands.now().map(({ state }) => state.state);
  return { seam, connection, say, states };
};

const reconnect = (seam: HandSeam): void => {
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  seam.line.hello();
};

const aWeekAndMore = 8 * 24 * 3_600_000;

test('lists each command as it was given and how it stands, until it is done', () => {
  const { seam, connection, say, states } = start();
  expect(connection.commands.now()).toEqual([]);
  const one = say('One');
  vi.advanceTimersByTime(1000);
  const two = say('Two');
  const args = { message: { text: 'One' }, mode: 'queue' };
  expect(connection.commands.now()).toEqual([
    {
      id: one.id,
      name: 'session.send',
      to: session,
      args,
      made: 1_000_000,
      ends: 1_000_000 + 7 * 24 * 3_600_000,
      state: { state: 'sending' },
    },
    expect.objectContaining({ id: two.id, made: 1_001_000 }),
  ]);
  seam.line.answer(seam.line.first('command.send'), {});
  seam.line.entries(result(1, { id: two.id, state: 'started' }));
  expect(states()).toEqual(['accepted', 'started']);
  seam.line.entries(result(2, { id: one.id, state: 'done' }));
  expect(connection.commands.now().map(({ id }) => id)).toEqual([two.id]);
});

test('one that failed, was refused or got no answer stays until it is dismissed', () => {
  const { seam, connection, say, states } = start();
  const failed = say('One');
  seam.line.entries(result(1, { id: failed.id, state: 'failed', code: 'busy' }));
  const refused = say('Two');
  seam.line.refuse(seam.line.last('command.send'), 'bad_request');
  const silent = say('Three');
  vi.advanceTimersByTime(aWeekAndMore);
  expect(states()).toEqual(['failed', 'refused', 'no_answer']);
  expect(connection.commands.now()[0]?.state).toEqual({ state: 'failed', code: 'busy' });
  connection.dismiss(refused.id);
  expect(states()).toEqual(['failed', 'no_answer']);
  connection.dismiss(failed.id);
  connection.dismiss(silent.id);
  connection.dismiss('nobody');
  expect(states()).toEqual([]);
});

test('one that is dismissed is let go, and one on its way cannot be', () => {
  const { seam, connection, say, states } = start();
  const sent = say('One');
  connection.dismiss(sent.id);
  seam.line.answer(seam.line.last('command.send'), {});
  connection.dismiss(sent.id);
  seam.line.entries(result(1, { id: sent.id, state: 'started' }));
  connection.dismiss(sent.id);
  expect(states()).toEqual(['started']);

  const late = say('Two');
  vi.advanceTimersByTime(aWeekAndMore);
  connection.dismiss(late.id);
  reconnect(seam);
  const ids = seam.line.asked('command.send').map(({ params }) => params);
  expect(ids).toMatchObject([{ id: sent.id }]);
  seam.line.entries(result(2, { id: late.id, state: 'done' }));
  expect(late.now()).toEqual({ state: 'no_answer' });
  expect(states()).toEqual(['started']);
});

test('one that is dismissed while it is looked into again is not sent any more', () => {
  const { seam, connection, say } = start();
  const sent = say('One');
  vi.advanceTimersByTime(aWeekAndMore);
  reconnect(seam);
  connection.dismiss(sent.id);
  vi.advanceTimersByTime(60_000);
  expect(seam.line.asked('command.send')).toHaveLength(1);
});

test('one that started can be dismissed once its time is over, and is then let go', () => {
  const { seam, connection, states } = start();
  const stop = connection.command('session.stop', session, { turn: 't1' });
  seam.line.entries(result(1, { id: stop.id, state: 'started' }));
  vi.advanceTimersByTime(119_999);
  connection.dismiss(stop.id);
  expect(states()).toEqual(['started']);
  vi.advanceTimersByTime(1);
  connection.dismiss(stop.id);
  expect(states()).toEqual([]);
  reconnect(seam);
  expect(seam.line.asked('command.send')).toHaveLength(0);
});

test('one that was withdrawn goes by itself', () => {
  const { seam, say, states } = start();
  const [one, two] = [say('One'), say('Two')];
  seam.line.entries(result(1, { id: one.id, state: 'refused', code: 'cancelled' }));
  seam.line.entries(result(2, { id: two.id, state: 'failed', code: 'cancelled' }));
  expect(one.now()).toEqual({ state: 'refused', code: 'cancelled' });
  expect(states()).toEqual(['failed']);
});

test('a refusal that is dismissed leaves no timer', () => {
  const { seam, connection, say } = start();
  const before = vi.getTimerCount();
  const sent = say('One');
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  connection.dismiss(sent.id);
  expect(vi.getTimerCount()).toBe(before);
});

test('a result that comes after all takes it off the list', () => {
  const { seam, say, states } = start();
  const sent = say('One');
  vi.advanceTimersByTime(aWeekAndMore);
  expect(states()).toEqual(['no_answer']);
  seam.line.entries(result(1, { id: sent.id, state: 'done' }));
  expect(states()).toEqual([]);
});

test('once the connection is closed, what was not done is still there', () => {
  const { connection, say, states } = start();
  say('One');
  connection.close();
  const late = say('Two');
  expect(connection.commands.now()).toMatchObject([
    { state: { state: 'no_answer' } },
    { state: { state: 'refused', code: 'closed' } },
  ]);
  connection.dismiss(late.id);
  expect(states()).toEqual(['no_answer']);
});
