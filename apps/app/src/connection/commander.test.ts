import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, result, session } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import type { SentCommand } from './commander.ts';
import { Connection } from './connection.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const start = (): { seam: HandSeam; connection: Connection; say: () => SentCommand } => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  const say = (): SentCommand =>
    connection.command('session.send', session, { message: { text: 'hello' }, mode: 'steer' });
  return { seam, connection, say };
};

const reconnect = (seam: HandSeam): void => {
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  seam.line.hello();
};

test('goes from sending to accepted, started and done with its answer', () => {
  const { seam, connection } = start();
  seam.line.hello();
  const open = connection.command('session.open', box, {
    agent: 'claude',
    title: 'New',
    message: { text: 'go' },
  });
  const states: string[] = [];
  open.watch(() => {
    states.push(open.now().state);
  });
  seam.line.answer(seam.line.last('command.send'), {});
  seam.line.entries(result(1, { id: open.id, state: 'started' }));
  seam.line.entries(result(2, { id: open.id, state: 'done', answer: { session } }));
  expect(states).toEqual(['accepted', 'started', 'done']);
  expect(open.now()).toEqual({ state: 'done', answer: { session } });
});

test('one made with no line is sent when there is one, and ends by the clock of the box', () => {
  const { seam, connection } = start();
  const stop = connection.command('session.stop', session, { turn: 't1' });
  vi.advanceTimersByTime(30_000);
  seam.line.hello({ clock: 1_030_000 + 5000 });
  // Two minutes from when the button was pressed, not from when it was sent.
  expect(seam.line.last('command.send').params).toEqual({
    id: stop.id,
    to: session,
    name: 'session.stop',
    args: { turn: 't1' },
    until: 1_000_000 + 120_000 + 5000,
  });
});

test('is sent again after silence and after a break, the same each time', () => {
  const { seam, say } = start();
  seam.line.hello();
  const sent = say();
  const { params } = seam.line.last('command.send');
  vi.advanceTimersByTime(15_000);
  expect(seam.line.asked('command.send').map((one) => one.params)).toEqual([params, params]);

  reconnect(seam);
  expect(seam.line.asked('command.send').map((one) => one.params)).toEqual([params]);
  seam.line.answer(seam.line.last('command.send'), {});
  expect(sent.now().state).toBe('accepted');

  // The box that took it may have gone to sleep before it passed it on.
  reconnect(seam);
  expect(seam.line.asked('command.send').map((one) => one.params)).toEqual([params]);
});

test('with no result in 10 seconds is sent once more on that line, and not after a result', () => {
  const { seam, say } = start();
  seam.line.hello();
  const first = say();
  seam.line.answer(seam.line.last('command.send'), {});
  vi.advanceTimersByTime(10_000);
  expect(seam.line.asked('command.send')).toHaveLength(2);
  seam.line.answer(seam.line.last('command.send'), {});
  vi.advanceTimersByTime(60_000);
  expect(seam.line.asked('command.send')).toHaveLength(2);

  seam.line.entries(result(1, { id: first.id, state: 'done' }));
  const second = say();
  seam.line.answer(seam.line.last('command.send'), {});
  seam.line.entries(result(2, { id: second.id, state: 'done' }));
  vi.advanceTimersByTime(60_000);
  expect(seam.line.asked('command.send')).toHaveLength(3);
  reconnect(seam);
  expect(seam.line.asked('command.send')).toHaveLength(0);
});

test('the first result counts, also one that comes before the answer', () => {
  const { seam, say } = start();
  seam.line.hello();
  const sent = say();
  seam.line.entries(result(1, { id: sent.id, state: 'refused', code: 'not_allowed' }));
  seam.line.answer(seam.line.last('command.send'), {});
  seam.line.entries(result(2, { id: sent.id, state: 'done' }));
  expect(sent.now()).toEqual({ state: 'refused', code: 'not_allowed' });
});

test('one that no box would take is refused, and a refused repeat changes nothing', () => {
  const { seam, say } = start();
  seam.line.hello();
  const bad = say();
  seam.line.refuse(seam.line.last('command.send'), 'bad_request');
  expect(bad.now()).toEqual({ state: 'refused', code: 'bad_request' });

  const good = say();
  seam.line.answer(seam.line.last('command.send'), {});
  vi.advanceTimersByTime(10_000);
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  expect(good.now().state).toBe('accepted');
});

test('with its time over it is not sent any more, and a late result still counts', () => {
  const { seam, connection } = start();
  const stop = connection.command('session.stop', session, { turn: 't1' });
  vi.advanceTimersByTime(120_000);
  expect(stop.now()).toEqual({ state: 'no_answer' });
  seam.line.hello();
  expect(seam.line.asked('command.send')).toHaveLength(0);
  seam.line.entries(result(1, { id: stop.id, state: 'started' }));
  expect(stop.now()).toEqual({ state: 'no_answer' });
  seam.line.entries(result(2, { id: stop.id, state: 'failed' }));
  expect(stop.now()).toEqual({ state: 'failed', code: 'unknown' });
});

test('one that has started stays so when it is sent again', () => {
  const { seam, say } = start();
  seam.line.hello();
  const sent = say();
  seam.line.entries(result(1, { id: sent.id, state: 'started' }));
  reconnect(seam);
  seam.line.answer(seam.line.last('command.send'), {});
  expect(sent.now()).toEqual({ state: 'started' });
});

test('the 10 seconds count from the line it was last sent on', () => {
  const { seam, say } = start();
  seam.line.hello();
  say();
  seam.line.answer(seam.line.last('command.send'), {});
  vi.advanceTimersByTime(8000);
  reconnect(seam);
  seam.line.answer(seam.line.last('command.send'), {});
  vi.advanceTimersByTime(9999);
  expect(seam.line.asked('command.send')).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(seam.line.asked('command.send')).toHaveLength(2);
});
