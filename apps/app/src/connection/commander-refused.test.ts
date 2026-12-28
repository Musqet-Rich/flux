import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { other, result, session } from '../../test/hand-line.ts';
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

// The ids of the commands that went out on this line.
const sentOn = (seam: HandSeam): unknown[] =>
  seam.line.asked('command.send').map(({ params }) => (params as { id: string }).id);

const passing = ['failed', 'away'];
const week = 7 * 24 * 3_600_000;

// Sent on two lines. The answer on the first is lost, if the box ever got it.
const sentTwice = (): ReturnType<typeof start> & { sent: SentCommand } => {
  const all = start();
  all.seam.line.hello();
  const sent = all.say();
  reconnect(all.seam);
  return { ...all, sent };
};

test.each(passing)('one that went out once and is refused as %s is not sent again', (code) => {
  const { seam, say } = start();
  seam.line.hello();
  const sent = say();
  seam.line.refuse(seam.line.last('command.send'), code);
  expect(sent.now()).toEqual({ state: 'refused', code });
  vi.advanceTimersByTime(60_000);
  expect(seam.line.asked('command.send')).toHaveLength(1);
  reconnect(seam);
  expect(seam.line.asked('command.send')).toHaveLength(0);
  vi.advanceTimersByTime(week);
  expect(sent.now()).toEqual({ state: 'refused', code });
  // Nobody waits for a result any more.
  seam.line.entries(result(1, { id: sent.id, state: 'done' }));
  expect(sent.now()).toEqual({ state: 'refused', code });
  // The daily question for the list is the only one left.
  expect(vi.getTimerCount()).toBe(1);
});

test.each(passing)(
  'one that went out more than once is still being sent after %s, and tried again after 30 seconds',
  (code) => {
    const { seam, sent } = sentTwice();
    const { params } = seam.line.last('command.send');
    const changed = vi.fn<() => void>();
    sent.watch(changed);
    seam.line.refuse(seam.line.last('command.send'), code);
    vi.advanceTimersByTime(29_999);
    expect(seam.line.asked('command.send')).toHaveLength(1);
    vi.advanceTimersByTime(1);
    seam.line.refuse(seam.line.last('command.send'), code);
    vi.advanceTimersByTime(30_000);
    expect(seam.line.asked('command.send').map((one) => one.params)).toEqual([
      params,
      params,
      params,
    ]);
    expect(sent.now()).toEqual({ state: 'sending' });
    expect(changed).not.toHaveBeenCalled();
    // From here on it is as any other: once more if there is no result.
    seam.line.answer(seam.line.last('command.send'), {});
    expect(sent.now()).toEqual({ state: 'accepted' });
    vi.advanceTimersByTime(10_000);
    expect(seam.line.asked('command.send')).toHaveLength(4);
  },
);

test('it does not wait the 30 seconds if there is a new line, and is then sent once', () => {
  const { seam, sent } = sentTwice();
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  reconnect(seam);
  expect(seam.line.last('command.send').params).toMatchObject({ id: sent.id });
  seam.line.answer(seam.line.last('command.send'), {});
  seam.line.entries(result(1, { id: sent.id, state: 'done' }));
  vi.advanceTimersByTime(60_000);
  expect(seam.line.asked('command.send')).toHaveLength(1);
});

test('one sent again on the same line, as there was no answer, went out more than once too', () => {
  const { seam, say } = start();
  seam.line.hello();
  const sent = say();
  vi.advanceTimersByTime(15_000);
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  expect(sent.now()).toEqual({ state: 'sending' });
  vi.advanceTimersByTime(30_000);
  expect(seam.line.asked('command.send')).toHaveLength(3);
});

test('a new message to the same session does not pass one that waits', () => {
  const { seam, connection, sent, say } = sentTwice();
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  connection.command('session.stop', other, { turn: 't1' });
  expect(seam.line.asked('command.send')).toHaveLength(2);
  const next = say();
  const ids = seam.line.asked('command.send').map(({ params }) => params);
  expect(ids.slice(2)).toMatchObject([{ id: sent.id }, { id: next.id }]);
  // From here on it is as any other: once more if there is no result, and not after the 30 seconds.
  const answerAll = (): void => {
    for (const question of seam.line.asked('command.send')) seam.line.answer(question, {});
  };
  answerAll();
  vi.advanceTimersByTime(10_000);
  answerAll();
  vi.advanceTimersByTime(60_000);
  const again = seam.line.asked('command.send').map(({ params }) => params);
  expect(again.filter((params) => JSON.stringify(params).includes(sent.id))).toHaveLength(3);
});

test('one that is with a box already is not sent again for a new one', () => {
  const { seam, say } = start();
  seam.line.hello();
  say();
  say();
  seam.line.answer(seam.line.first('command.send'), {});
  say();
  expect(seam.line.asked('command.send')).toHaveLength(3);
});

test('a result ends the tries', () => {
  const { seam, sent } = sentTwice();
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  seam.line.entries(result(1, { id: sent.id, state: 'done' }));
  expect(sent.now()).toEqual({ state: 'done' });
  vi.advanceTimersByTime(60_000);
  expect(seam.line.asked('command.send')).toHaveLength(1);
});

test('the end of its time ends the tries', () => {
  const { seam, connection } = start();
  seam.line.hello();
  const stop = connection.command('session.stop', session, { turn: 't1' });
  reconnect(seam);
  vi.advanceTimersByTime(100_000);
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  const tries = seam.line.asked('command.send').length;
  vi.advanceTimersByTime(60_000);
  expect(stop.now()).toEqual({ state: 'no_answer' });
  expect(seam.line.asked('command.send')).toHaveLength(tries);
});

test('one that a box has stays accepted, and a refused repeat is tried again', () => {
  const { seam, say } = start();
  seam.line.hello();
  const sent = say();
  seam.line.answer(seam.line.last('command.send'), {});
  vi.advanceTimersByTime(10_000);
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  expect(sent.now()).toEqual({ state: 'accepted' });
  vi.advanceTimersByTime(30_000);
  expect(seam.line.asked('command.send')).toHaveLength(3);
  // Only its result counts now, whatever a box says to the repeat.
  seam.line.refuse(seam.line.last('command.send'), 'not_found');
  expect(sent.now()).toEqual({ state: 'accepted' });
});

test('one that has started is not tried again on its line', () => {
  const { seam, sent } = sentTwice();
  seam.line.entries(result(1, { id: sent.id, state: 'started' }));
  reconnect(seam);
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  vi.advanceTimersByTime(60_000);
  expect(seam.line.asked('command.send')).toHaveLength(1);
  expect(sent.now()).toEqual({ state: 'started' });
});

test('any other refusal is for good, however often it went out, but a result still counts', () => {
  const { seam, sent } = sentTwice();
  seam.line.refuse(seam.line.last('command.send'), 'not_found');
  expect(sent.now()).toEqual({ state: 'refused', code: 'not_found' });
  vi.advanceTimersByTime(60_000);
  expect(seam.line.asked('command.send')).toHaveLength(1);
  reconnect(seam);
  expect(seam.line.asked('command.send')).toHaveLength(0);
  // The first box did it after all.
  seam.line.entries(result(1, { id: sent.id, state: 'done' }));
  expect(sent.now()).toEqual({ state: 'done' });
});

test('one that is still being sent can be cancelled', () => {
  const { seam, connection, sent } = sentTwice();
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  const cancel = connection.command('cancel', session, { command: sent.id });
  // Only that goes out, or the box would do the message first.
  expect(sentOn(seam)).toEqual([sent.id, cancel.id]);
  seam.line.answer(seam.line.last('command.send'), {});
  seam.line.entries(result(1, { id: sent.id, state: 'refused', code: 'cancelled' }));
  expect(sent.now()).toEqual({ state: 'refused', code: 'cancelled' });
  reconnect(seam);
  expect(sentOn(seam)).toEqual([cancel.id]);
});

test('on a new line a cancel goes out before the command it names, and once', () => {
  const { seam, connection, sent, say } = sentTwice();
  const cancel = connection.command('cancel', session, { command: sent.id });
  const next = say();
  reconnect(seam);
  expect(sentOn(seam)).toEqual([cancel.id, sent.id, next.id]);
  // The same if a box had taken the cancel: the one of this line may not know it yet.
  seam.line.answer(seam.line.first('command.send'), {});
  reconnect(seam);
  expect(sentOn(seam)).toEqual([cancel.id, sent.id, next.id]);
});

test('a cancel that waits out a full disk still goes before the command it names', () => {
  const { seam, connection, sent } = sentTwice();
  const cancel = connection.command('cancel', session, { command: sent.id });
  reconnect(seam);
  // The message is refused first, so its 30 seconds are over first.
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  vi.advanceTimersByTime(1000);
  seam.line.refuse(seam.line.first('command.send'), 'failed');
  vi.advanceTimersByTime(29_000);
  expect(sentOn(seam).slice(2)).toEqual([cancel.id, sent.id]);
  seam.line.answer(seam.line.last('command.send'), {});
  vi.advanceTimersByTime(1000);
  expect(sentOn(seam)).toHaveLength(4);
});

test('a cancel that is on its way does not go again with its message', () => {
  const { seam, connection, sent, say } = sentTwice();
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  const cancel = connection.command('cancel', session, { command: sent.id });
  const next = say();
  expect(sentOn(seam)).toEqual([sent.id, cancel.id, sent.id, next.id]);
});

test('nor does one that was refused for good', () => {
  const { seam, connection, sent, say } = sentTwice();
  seam.line.refuse(seam.line.last('command.send'), 'failed');
  const cancel = connection.command('cancel', session, { command: sent.id });
  seam.line.refuse(seam.line.last('command.send'), 'not_found');
  const next = say();
  expect(cancel.now()).toEqual({ state: 'refused', code: 'not_found' });
  expect(sentOn(seam)).toEqual([sent.id, cancel.id, sent.id, next.id]);
});
