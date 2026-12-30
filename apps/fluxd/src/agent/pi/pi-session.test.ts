import { expect, onTestFinished, test, vi } from 'vitest';

import { type PretendPi, pretendPi, queue, said, settled, user } from '../../../test/pretend-pi.ts';
import { kinds } from '../../../test/running-agent.ts';
import { AgentGoneError } from '../agent-gone-error.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';

const soon = (look: () => unknown): ReturnType<typeof expect.poll> =>
  expect.poll(look, { interval: 1 });

const types = (pi: PretendPi): unknown[] => pi.got.map(({ type }) => type);

// Sends a message and has Pi begin a turn with it.
const openTurn = async (pi: PretendPi, id = 'a'): Promise<void> => {
  pi.session.send({ id, text: `text of ${id}` });
  await soon(() => kinds(pi.events)).toContain('turn-opened');
  pi.say({ type: 'agent_start' }, user(`text of ${id}`));
};

const queued = (pi: PretendPi): void => {
  pi.answers['prompt'] = ({ message }) => {
    pi.say(queue(String(message)));
    return { disposition: 'queued' };
  };
};

test('a message in the history, still held, or read is not given again', async () => {
  const pi = await pretendPi({ read: ['old'] });
  expect(pi.session.send({ id: 'old', text: '' })).toBe('repeat');
  await openTurn(pi);
  expect(pi.session.send({ id: 'a', text: '' })).toBe('repeat');
  queued(pi);
  pi.session.send({ id: 'b', text: 'more' });
  expect(pi.session.send({ id: 'b', text: 'more' })).toBe('repeat');
  await soon(() => types(pi)).toEqual(['prompt', 'prompt']);
});

test('one that was dropped can be given to the same process again', async () => {
  const pi = await pretendPi();
  await openTurn(pi);
  queued(pi);
  pi.session.send({ id: 'b', text: 'more' });
  await soon(() => types(pi)).toHaveLength(2);
  pi.answers['clear_queue'] = () => ({ steering: ['more'], followUp: [] });
  await expect(pi.session.cancel('b')).resolves.toBe(true);
  expect(pi.session.send({ id: 'b', text: 'more' })).toBe('given');
  await soon(() => types(pi)).toEqual(['prompt', 'prompt', 'clear_queue', 'prompt']);
});

test('what is given is written down before it is sent', async () => {
  const pi = await pretendPi();
  pi.session.send({ id: 'a', text: 'work' });
  expect(pi.got).toEqual([]);
  expect(pi.given.at(-1)).toMatchObject({ line: 'given', id: 'a' });
});

test('one that cannot be written down is not sent', async () => {
  const pi = await pretendPi({ isFull: true });
  expect(() => pi.session.send({ id: 'a', text: 'work' })).toThrow('no space left');
  await pi.session.stop();
  expect(types(pi)).toEqual(['clear_queue']);
  expect(pi.events).toEqual([]);
});

test('stop drops what is unread, ends the turn, and waits for its end', async () => {
  const pi = await pretendPi();
  await openTurn(pi);
  queued(pi);
  pi.session.send({ id: 'b', text: 'more' });
  await soon(() => types(pi)).toHaveLength(2);
  pi.session.send({ id: 'c', text: 'never sent' });
  pi.answers['clear_queue'] = () => ({ steering: ['more'], followUp: [] });
  pi.answers['abort'] = () => {
    pi.say({ type: 'agent_settled', aborted: true });
    return {};
  };
  await pi.session.stop();
  expect(kinds(pi.events).slice(-3)).toEqual(['c dropped', 'b dropped', 'turn-ended']);
  expect(pi.events.at(-1)).toMatchObject({ how: 'stopped', answered: ['a'] });
  expect(types(pi)).toEqual(['prompt', 'prompt', 'clear_queue', 'abort']);
});

test('stop with no turn open only drops', async () => {
  const pi = await pretendPi();
  await pi.session.stop();
  expect(types(pi)).toEqual(['clear_queue']);
  expect(pi.events).toEqual([]);
});

test('stop ends the turn of a message that Pi took and gave up before it said so', async () => {
  const pi = await pretendPi();
  pi.answers['abort'] = () => {
    pi.say({ type: 'agent_settled', aborted: true });
    return {};
  };
  pi.session.send({ id: 'a', text: 'work' });
  await soon(() => types(pi)).toEqual(['prompt']);
  await pi.session.stop();
  expect(pi.events.at(-1)).toMatchObject({ how: 'stopped', answered: ['a'] });
});

test('one that does not stop is ended, and that is its last word', async () => {
  const pi = await pretendPi({ stopWithinMs: 1 });
  await openTurn(pi);
  await pi.session.stop();
  pi.say(settled);
  expect(pi.events.at(-1)).toEqual({ kind: 'exited', how: 'died', reason: 'it did not stop' });
  expect(pi.endings()).toBe(1);
});

test('a stop that worked does not end the process later', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const pi = await pretendPi({ stopWithinMs: 5 });
  await pi.session.stop();
  vi.advanceTimersByTime(10);
  expect(pi.endings()).toBe(0);
});

test('a message that Pi refuses while it compacts is given again after that', async () => {
  const pi = await pretendPi();
  pi.answers['prompt'] = () => ({
    error: 'Cannot submit a prompt while compaction is in progress.',
  });
  pi.say({ type: 'compaction_start', reason: 'threshold' });
  pi.session.send({ id: 'a', text: 'work' });
  await soon(() => types(pi)).toEqual(['prompt']);
  expect(kinds(pi.events)).toEqual(['a waiting']);
  pi.answers['prompt'] = () => ({ disposition: 'started' });
  pi.say({
    type: 'compaction_end',
    result: { tokensBefore: 90_000, estimatedTokensAfter: 100, usage: { input: 7, output: 1 } },
  });
  await soon(() => types(pi)).toEqual(['prompt', 'prompt']);
  await soon(() => kinds(pi.events)).toEqual(['a waiting', 'compacted', 'turn-opened']);
  await expect(pi.session.takeUsage()).resolves.toEqual([
    { model: 'here/large', input: 7, output: 1 },
  ]);
});

test('a stop ends a compaction, and drops the message that waited for it', async () => {
  const pi = await pretendPi();
  pi.answers['prompt'] = () => ({ error: 'compaction is in progress' });
  pi.say({ type: 'compaction_start', reason: 'threshold' });
  pi.session.send({ id: 'a', text: 'work' });
  await soon(() => types(pi)).toEqual(['prompt']);
  pi.answers['abort'] = () => {
    pi.say({ type: 'compaction_end', aborted: true });
    return {};
  };
  await pi.session.stop();
  expect(kinds(pi.events)).toEqual(['a waiting', 'a dropped']);
  expect(types(pi)).toEqual(['prompt', 'abort', 'clear_queue']);
});

test('compacts between turns only, and says how that went', async () => {
  const pi = await pretendPi();
  await expect(pi.session.compact('the plan')).resolves.toEqual({
    ok: true,
    before: 5000,
    after: 100,
  });
  expect(pi.got.at(-1)).toMatchObject({ type: 'compact', customInstructions: 'the plan' });
  pi.answers['compact'] = () => ({ error: 'Nothing to compact (session too small)' });
  await expect(pi.session.compact('')).resolves.toEqual({
    ok: false,
    reason: 'Nothing to compact (session too small)',
  });
  pi.answers['compact'] = () => ({});
  await expect(pi.session.compact('')).resolves.toMatchObject({ ok: false });
  await openTurn(pi);
  await expect(pi.session.compact('')).resolves.toMatchObject({ ok: false, isBusy: true });
});

test('the size after a compaction is its guess until an answer tells it', async () => {
  const pi = await pretendPi();
  pi.answers['get_session_stats'] = () => ({ contextUsage: { tokens: null, contextWindow: 9000 } });
  await expect(pi.session.contextSize()).rejects.toThrow(AgentRefusedError);
  pi.say({ type: 'compaction_end', result: { tokensBefore: 8000, estimatedTokensAfter: 70 } });
  await expect(pi.session.contextSize()).resolves.toEqual({ size: 70, window: 9000 });
  pi.say(said('hello'));
  await expect(pi.session.contextSize()).rejects.toThrow(AgentRefusedError);
});

test('once it is gone all waiting calls are told, and so are later ones', async () => {
  const pi = await pretendPi();
  pi.answers['compact'] = undefined;
  await openTurn(pi);
  pi.say(settled);
  const waiting = pi.session.compact('');
  await soon(() => types(pi)).toContain('compact');
  pi.die('exit code 1');
  await expect(waiting).rejects.toThrow(AgentGoneError);
  expect(pi.events.at(-1)).toEqual({ kind: 'exited', how: 'died', reason: 'exit code 1' });
  await expect(pi.session.takeUsage()).rejects.toThrow(AgentGoneError);
  await expect(pi.session.contextSize()).rejects.toThrow(AgentGoneError);
  await expect(pi.session.cancel('a')).rejects.toThrow(AgentGoneError);
  await expect(pi.session.stopBackground()).rejects.toThrow(AgentGoneError);
  await expect(pi.session.stop()).rejects.toThrow(AgentGoneError);
  await expect(pi.session.compact('')).rejects.toThrow(AgentGoneError);
  expect(() => pi.session.send({ id: 'z', text: '' })).toThrow(AgentGoneError);
  expect(() => {
    pi.session.answer();
  }).toThrow(AgentGoneError);
  await expect(pi.session.end()).resolves.toBeUndefined();
  expect(pi.endings()).toBe(0);
});

test.each(['clear_queue', 'abort'])(
  'a stop that waits resolves when the process dies, with %s unanswered',
  async (unanswered) => {
    const pi = await pretendPi();
    pi.answers[unanswered] = undefined;
    await openTurn(pi);
    const stopped = pi.session.stop();
    await soon(() => types(pi)).toContain(unanswered);
    pi.die('exit code 1');
    await stopped;
    expect(pi.events.at(-1)).toEqual({ kind: 'exited', how: 'died', reason: 'exit code 1' });
  },
);

test('an end that was asked for says so, and nothing comes after it', async () => {
  const pi = await pretendPi();
  await openTurn(pi);
  const ended = pi.session.end();
  pi.say(settled);
  await ended;
  expect(pi.events.at(-1)).toEqual({ kind: 'exited', how: 'ended', reason: 'asked to end' });
  expect(kinds(pi.events)).not.toContain('turn-ended');
});
