import { getEventListeners } from 'node:events';
import { afterEach, expect, test, vi } from 'vitest';

import { askCancelRig } from '../../test/ask-cancel-rig.ts';
import { prCancelRig } from '../../test/pr-cancel-rig.ts';
import type { PiExtensionApi } from './flux-pi-extension.ts';
import fluxPiExtension from './flux-pi-extension.ts';

// pi aborting its turn during a PR tool call reaches the daemon-side wait: the real pi extension
// hangs up its control connection, the real control socket aborts the handler's signal, and the
// real pr-control wait over the real poller ends at once, leaving no timer and no listener. During
// flux_ask it reaches the real control handler the same way and settles the ask as aborted.

type Tool = Parameters<PiExtensionApi['registerTool']>[0];
const savedEnv = { ...process.env };

afterEach(() => {
  vi.useRealTimers();
  process.env = { ...savedEnv };
});

const tools = (): Record<string, Tool> => {
  const registered: Record<string, Tool> = {};
  fluxPiExtension({
    registerTool: (definition) => {
      registered[definition.name] = definition;
    },
  });
  return registered;
};

// One registered tool, failing loudly when it is not.
const tool = (name: string): Tool =>
  tools()[name] ?? expect.unreachable(`${name} is not registered`);

// A status of a PR not read yet waits (at most 90 seconds) for the poll that reads it.
test.each([
  ['flux_pr_wait', 'timeout'],
  ['flux_pr_status', 'pending'],
] as const)(
  "aborting pi's turn during %s ends the daemon-side wait, with no waiter or timer left",
  async (name, outcome) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { path, socket, started } = await prCancelRig.daemon();
    process.env['FLUX_CONTROL_SOCKET'] = path;
    process.env['FLUX_SESSION'] = 's1';
    const turn = new AbortController();
    const call = tool(name).execute('t', { pr: 'o/r#7', until: 'merged' }, turn.signal);
    const { answer, signal } = await started;
    // The wait's timeout is the only timer running while it waits on the next poll.
    expect(vi.getTimerCount()).toBe(1);
    // And two listen on the connection: the wait itself, and its place among the poller's waiters.
    expect(getEventListeners(signal, 'abort')).toHaveLength(2);
    turn.abort();
    await expect(call).rejects.toThrow('aborted by the operator');
    expect(await answer).toMatchObject({ outcome });
    expect(signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    // Nothing listens on the gone connection: the wait and its place among the poller's waiters.
    expect(getEventListeners(signal, 'abort')).toHaveLength(0);
    await socket.close();
  },
);

test("aborting pi's turn during flux_ask settles the ask as aborted; a late answer is refused", async () => {
  const { path, socket, harness, started } = await askCancelRig.daemon();
  process.env['FLUX_CONTROL_SOCKET'] = path;
  process.env['FLUX_SESSION'] = 'kid';
  const turn = new AbortController();
  const call = tool('flux_ask').execute('t', { question: 'Deploy now?' }, turn.signal);
  const { answer, signal, askId } = await started;
  turn.abort();
  await expect(call).rejects.toThrow('aborted by the operator');
  expect(await answer).toEqual({ answer: '', by: 'aborted' });
  expect(signal.aborted).toBe(true);
  expect(harness.asks.pending()).toEqual([]);
  expect(harness.emitted.at(-1)?.payload).toEqual({ askId, answer: '', by: 'aborted' });
  // A late answer finds nothing pending: the operator's is refused, a manager's already_answered.
  expect(harness.asks.answer(askId, 'yes')).toBe(false);
  await expect(
    harness.handle({ type: 'session.answer', session: 'mgr', target: 'kid', askId, answer: 'yes' }),
  ).rejects.toThrow(/^already_answered: .* aborted$/u);
  expect(harness.emitted.map((e) => e.type)).toEqual(['ask', 'ask.answered']);
  await socket.close();
});
