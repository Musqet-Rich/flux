import { expect, onTestFinished, test, vi } from 'vitest';

import {
  aborted,
  init,
  moved,
  openTurn,
  pretendClaude,
  result,
  said,
  totals,
} from '../../../test/pretend-claude.ts';
import { kinds } from '../../../test/running-agent.ts';
import { AgentGoneError } from '../agent-gone-error.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';
import { compactMargin } from './compact-margin.ts';

const request = (subtype: string, more: object = {}): object => ({
  type: 'control_request',
  request: { subtype, ...more },
});

test('a message in the history, still held, or read is not given again', () => {
  const claude = pretendClaude({ read: ['old'] });
  expect(claude.session.send({ id: 'old', text: '' })).toBe('repeat');
  claude.session.send({ id: 'a', text: '' });
  expect(claude.session.send({ id: 'a', text: '' })).toBe('repeat');
  claude.say(moved('a', 'started'), init, result());
  expect(claude.session.send({ id: 'a', text: '' })).toBe('repeat');
  expect(claude.got).toEqual([expect.objectContaining({ uuid: 'a' })]);
});

test('a message is dropped only when it was never read', async () => {
  const claude = pretendClaude();
  const read = openTurn(claude, 'read');
  claude.session.send({ id: 'late', text: '' });
  await expect(claude.session.cancel('late')).resolves.toBe(true);
  claude.say(moved('late', 'cancelled'));
  // Said of a message that was read, when its turn failed.
  claude.say(result({ is_error: true }), moved(read, 'cancelled'));
  expect(kinds(claude.events).filter((kind) => kind.endsWith('dropped'))).toEqual(['late dropped']);
  expect(claude.session.send({ id: 'late', text: '' })).toBe('resume-first');
  claude.answers['cancel_async_message'] = () => ({ cancelled: false });
  await expect(claude.session.cancel('late')).resolves.toBe(false);
});

test('stop drops what is unread, ends the turn, and waits for its end', async () => {
  const claude = pretendClaude();
  openTurn(claude, 'a');
  claude.session.send({ id: 'b', text: '' });
  claude.answers['interrupt'] = () => {
    claude.say(aborted);
    return {};
  };
  await claude.session.stop();
  expect(claude.events.at(-1)).toMatchObject({
    kind: 'turn-ended',
    how: 'stopped',
    answered: ['a'],
  });
  expect(claude.got.slice(-2)).toMatchObject([
    request('cancel_async_message', { message_uuid: 'b' }),
    request('interrupt'),
  ]);
});

test('stop with no turn open only drops', async () => {
  const claude = pretendClaude();
  claude.session.send({ id: 'a', text: '' });
  await claude.session.stop();
  expect(kinds(claude.events)).toEqual(['a waiting', 'a dropped']);
  expect(claude.got).not.toContainEqual(expect.objectContaining(request('interrupt')));
});

test('stop ends the turn of a message that was taken but not yet said to be read', async () => {
  const claude = pretendClaude();
  claude.session.send({ id: 'a', text: '' });
  claude.answers['cancel_async_message'] = () => ({ cancelled: false });
  claude.answers['interrupt'] = () => {
    claude.say(moved('a', 'started'), init, aborted);
    return {};
  };
  await claude.session.stop();
  expect(claude.events.at(-1)).toMatchObject({ how: 'stopped', answered: ['a'] });
});

test('one that does not stop is ended, and that is its last word', async () => {
  const claude = pretendClaude({ stopWithinMs: 1 });
  openTurn(claude, 'a');
  await claude.session.stop();
  claude.say(result());
  expect(claude.events.at(-1)).toEqual({
    kind: 'exited',
    how: 'died',
    reason: 'it did not stop',
  });
  expect(claude.endings()).toBe(1);
});

test.each(['none', 'cancel_async_message', 'interrupt'])(
  'a stop that waits resolves when the process dies, with %s unanswered',
  async (unanswered) => {
    const claude = pretendClaude();
    claude.answers[unanswered] = undefined;
    openTurn(claude);
    claude.session.send({ id: 'late', text: '' });
    const stopped = claude.session.stop();
    await claude.session.takeUsage();
    claude.die('exit code 1');
    await stopped;
    expect(claude.events.at(-1)).toEqual({ kind: 'exited', how: 'died', reason: 'exit code 1' });
  },
);

test('once it is gone all waiting calls are told, and so are later ones', async () => {
  const claude = pretendClaude();
  claude.answers['set_model'] = undefined;
  const waiting = claude.session.setModel('small');
  const compacting = claude.session.compact('');
  claude.die('exit code 1');
  await expect(waiting).rejects.toThrow(AgentGoneError);
  await expect(compacting).rejects.toThrow(AgentGoneError);
  await expect(claude.session.takeUsage()).rejects.toThrow(AgentGoneError);
  await expect(claude.session.stop()).rejects.toThrow(AgentGoneError);
  await expect(claude.session.compact('')).rejects.toThrow(AgentGoneError);
  expect(() => claude.session.send({ id: 'a', text: '' })).toThrow(AgentGoneError);
  expect(() => {
    claude.session.answer('q', { allow: true });
  }).toThrow(AgentGoneError);
  await expect(claude.session.end()).resolves.toBeUndefined();
  expect(claude.endings()).toBe(0);
});

test('an end that was asked for says so, and nothing comes after it', async () => {
  const claude = pretendClaude();
  openTurn(claude);
  const ended = claude.session.end();
  claude.say(result());
  await ended;
  expect(claude.events.at(-1)).toEqual({ kind: 'exited', how: 'ended', reason: 'asked to end' });
  expect(kinds(claude.events)).not.toContain('turn-ended');
});

test('a stop goes on when Claude refuses a part of it, and waits for the end', async () => {
  const claude = pretendClaude();
  claude.answers['cancel_async_message'] = undefined;
  claude.answers['interrupt'] = undefined;
  openTurn(claude);
  claude.session.send({ id: 'late', text: '' });
  const stopped = claude.session.stop();
  const refuse = (): void => {
    const response = { subtype: 'error', request_id: claude.got.at(-1)?.['request_id'] };
    claude.say({ type: 'control_response', response });
  };
  refuse();
  await claude.session.takeUsage();
  await expect.poll(() => claude.got.at(-1)).toMatchObject(request('interrupt'));
  refuse();
  claude.say(aborted);
  await stopped;
  expect(claude.events.at(-1)).toMatchObject({ kind: 'turn-ended', how: 'stopped' });
});

test('the first reason to end it is the one that is told', async () => {
  const claude = pretendClaude();
  claude.say({ ...init, session_id: 'another' });
  await claude.session.end();
  expect(claude.events).toMatchObject([{ how: 'died', reason: 'it went on as another session' }]);
});

test('a stop that worked does not end the process later', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const claude = pretendClaude({ stopWithinMs: 5 });
  await claude.session.stop();
  vi.advanceTimersByTime(10);
  expect(claude.endings()).toBe(0);
});

test('a compaction that was taken already is stopped, and still is no turn', async () => {
  const claude = pretendClaude();
  const compacted = claude.session.compact('');
  claude.answers['cancel_async_message'] = () => ({ cancelled: false });
  claude.answers['interrupt'] = () => {
    claude.say(init, aborted);
    return {};
  };
  await claude.session.stop();
  await expect(compacted).resolves.toMatchObject({ ok: false });
  expect(kinds(claude.events)).toEqual(['model']);
});

test('a compaction can be stopped before it began, and has to wait for a turn', async () => {
  const claude = pretendClaude();
  const compacted = claude.session.compact('');
  await claude.session.stop();
  await expect(compacted).resolves.toEqual({ ok: false, reason: 'it was stopped' });
  openTurn(claude);
  const busy = { ok: false, isBusy: true };
  await expect(claude.session.compact('')).resolves.toMatchObject(busy);
});

test('a question is answered by the id of its tool call, once', () => {
  const claude = pretendClaude();
  const ask = { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'ls' } };
  const asked = (id: string, call: string): void => {
    const question = { ...ask, tool_use_id: call };
    claude.say({ type: 'control_request', request_id: id, request: question });
  };
  asked('r1', 'call-1');
  asked('r2', 'call-2');
  asked('r3', 'call-3');
  expect(claude.events[0]).toEqual({
    kind: 'permission-asked',
    id: 'call-1',
    tool: 'Bash',
    input: { command: 'ls' },
  });
  claude.say({ type: 'control_cancel_request', request_id: 'r3' });
  claude.session.answer('call-1', { allow: true });
  claude.session.answer('call-1', { allow: false, reason: 'twice' });
  claude.session.answer('call-2', { allow: false, reason: 'not now' });
  claude.session.answer('call-3', { allow: true });
  expect(claude.got.map((one) => one['response'])).toEqual([
    {
      subtype: 'success',
      request_id: 'r1',
      response: { behavior: 'allow', updatedInput: { command: 'ls' } },
    },
    {
      subtype: 'success',
      request_id: 'r2',
      response: { behavior: 'deny', message: 'not now' },
    },
  ]);
});

test('a request it does not know is refused, not left open', () => {
  const claude = pretendClaude();
  claude.say({ type: 'control_request', request_id: 'r', request: { subtype: 'new_thing' } });
  expect(claude.got).toMatchObject([{ response: { subtype: 'error', request_id: 'r' } }]);
});

const usage = (input: number) => () => ({ session: { model_usage: totals(input) } });

test('the used totals are counted once, also when a turn is about to be cut', async () => {
  const claude = pretendClaude();
  claude.answers['get_usage'] = usage(1000);
  const read = vi.fn<() => Promise<void>>(() => Promise.resolve());
  await claude.session.ready(read);
  expect(read).toHaveBeenCalledOnce();
  openTurn(claude);
  claude.say(result({ modelUsage: totals(1200) }));
  expect(claude.events.at(-1)).toMatchObject({ usage: [{ input: 200, output: 0 }] });
  claude.answers['get_usage'] = usage(1500);
  await expect(claude.session.takeUsage()).resolves.toMatchObject([{ input: 300 }]);
  await expect(claude.session.takeUsage()).resolves.toEqual([]);
});

test('the size, the window of the model, and where it compacts', async () => {
  const claude = pretendClaude();
  const size = { totalTokens: 500, maxTokens: 233_000, autoCompactThreshold: 200_000 };
  claude.answers['get_context_usage'] = () => ({ ...size, isAutoCompactEnabled: false });
  await expect(claude.session.contextSize()).resolves.toEqual({
    size: 500,
    window: 233_000,
    compactsAtMost: 200_000,
  });
  openTurn(claude);
  claude.say(result({ modelUsage: totals(1) }));
  claude.answers['get_context_usage'] = () => ({ ...size, isAutoCompactEnabled: true });
  await expect(claude.session.contextSize()).resolves.toEqual({
    size: 500,
    window: 1_000_000,
    compactsAt: 200_000,
    compactsAtMost: 967_000,
  });
  claude.answers['get_context_usage'] = () => ({ totalTokens: 5, isAutoCompactEnabled: true });
  await expect(claude.session.contextSize()).resolves.toStrictEqual({
    size: 5,
    window: 1_000_000,
    compactsAtMost: 967_000,
  });
  claude.answers['get_context_usage'] = () => ({});
  await expect(claude.session.contextSize()).rejects.toThrow(AgentRefusedError);
});

test('model, effort and background work are set by what the person picked', async () => {
  const claude = pretendClaude();
  await expect(claude.session.setModel('small')).resolves.toBe('set');
  await claude.session.setEffort('low');
  await claude.session.setEffort(null);
  await claude.session.stopBackground('work-1');
  expect(claude.got).toMatchObject([
    request('set_model', { model: 'small' }),
    request('get_context_usage', {}),
    request('apply_flag_settings', { settings: { effortLevel: 'low' } }),
    request('apply_flag_settings', { settings: { effortLevel: null } }),
    request('stop_task', { task_id: 'work-1' }),
  ]);
});

const usageOf =
  (size: number, window: number): (() => object) =>
  () => ({
    totalTokens: size,
    maxTokens: window,
  });

test('a model that is too small for what the session holds is given back', async () => {
  const claude = pretendClaude();
  // Room for the answer goes off the window, as Claude itself reckons.
  claude.answers['get_context_usage'] = usageOf(167_000, 200_000);
  await expect(claude.session.setModel('small')).resolves.toBe('set');
  claude.answers['get_context_usage'] = usageOf(167_001, 200_000);
  await expect(claude.session.setModel('tiny')).resolves.toBe('too-large');
  // It leaves words in the history each time, so it is not set again as long as it cannot fit.
  await expect(claude.session.setModel('tiny')).resolves.toBe('too-large');
  expect(claude.got).toMatchObject([
    request('set_model', { model: 'small' }),
    request('get_context_usage', {}),
    request('set_model', { model: 'tiny' }),
    request('get_context_usage', {}),
    request('set_model', { model: 'small' }),
    request('get_context_usage', {}),
  ]);
  claude.answers['get_context_usage'] = usageOf(9000, 200_000);
  await expect(claude.session.setModel('tiny')).resolves.toBe('set');
});

test('a model is set also if it does not say how much the session holds', async () => {
  const claude = pretendClaude();
  claude.answers['get_context_usage'] = () => ({});
  await expect(claude.session.setModel('small')).resolves.toBe('set');
});

test('the window that Flux set itself says nothing of how large that of a model is', async () => {
  const claude = pretendClaude({ compacts: { givenWindow: 233_000, margin: compactMargin() } });
  claude.answers['get_context_usage'] = usageOf(210_000, 233_000);
  await expect(claude.session.setModel('small')).resolves.toBe('set');
});

test('it lists its models and their efforts as it gave them when it was started', async () => {
  const claude = pretendClaude();
  expect(claude.session.offers).toEqual({ models: [] });
  const model = {
    value: 'default',
    displayName: 'Default',
    description: 'For most work',
    resolvedModel: 'large-1',
    supportedEffortLevels: ['low', 'high', 5],
  };
  claude.answers['initialize'] = () => ({
    claude_code_version: '9.8.7',
    models: [
      model,
      model,
      { value: 'small', description: `${'a'.repeat(299)}🙂` },
      { displayName: 'No name to choose it by' },
      'odd',
    ],
  });
  await claude.session.ready(() => Promise.resolve());
  expect(claude.session.offers).toEqual({
    version: '9.8.7',
    models: [
      {
        id: 'default',
        name: 'Default',
        about: 'For most work',
        runs: 'large-1',
        efforts: ['low', 'high'],
      },
      // No character of it is cut in two.
      { id: 'small', name: 'small', about: 'a'.repeat(299), efforts: [] },
    ],
  });
});

const by = (model: string, more = {}): ReturnType<typeof said> =>
  said('text', { message: { model, content: [{ type: 'text', text: 'text' }] }, ...more });

test('which model answers is told once, and not that of a subagent or of its own words', () => {
  const claude = pretendClaude();
  openTurn(claude);
  claude.say(by('<synthetic>'), by('tiny', { parent_tool_use_id: 'tool-1' }));
  claude.say(by('large'), by('large'), by('small'), result());
  openTurn(claude);
  claude.say(by('small'));
  const answering = claude.events.filter(({ kind }) => kind === 'answering');
  expect(answering).toMatchObject([{ model: 'large' }, { model: 'small' }, { model: 'small' }]);
});

test('text that would begin another session reaches it as plain text', () => {
  const claude = pretendClaude();
  const texts = ['/clear', '/NEW name', '/reset', '/clearly', '/usage', 'see /clear'];
  for (const text of texts) claude.session.send({ id: text, text });
  expect(claude.got).toMatchObject(
    [' /clear', ' /NEW name', ' /reset', '/clearly', '/usage', 'see /clear'].map((content) => ({
      message: { content },
    })),
  );
});

test('it is told that its tools are others now, on the way that it asks for them', async () => {
  const claude = pretendClaude();
  claude.answers['mcp_message'] = () => ({});
  await claude.session.toolsChanged();
  const message = { jsonrpc: '2.0', method: 'notifications/tools/list_changed' };
  expect(claude.got).toMatchObject([request('mcp_message', { server_name: 'flux', message })]);
});
