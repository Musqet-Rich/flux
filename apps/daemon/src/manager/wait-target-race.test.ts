import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { afterEach, expect, test, vi } from 'vitest';

import { sessionHarness } from '../../test/session-harness.ts';
import { createAskRegistry } from '../create-ask-registry.ts';
import { createControlHandler } from '../create-control-handler.ts';
import { createSessionWaits } from './create-session-waits.ts';
import type { WaitAnswer } from './wait-target.ts';

// A manager's send and then its `flux_session_wait` at once (ADR 0046 § 1), through the real
// supervisor and the fake agent replaying a real capture: the write counts as pending from the
// moment the send returns, so an `idle` wait outlasts the turn it started, and a write folded
// into a running turn keeps the wait going until the turn binder lets it go.

const unused = (): Promise<never> => Promise.reject(new Error('unused'));

afterEach(() => {
  vi.useRealTimers();
});

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const idles = (emitted: FluxEvent[]): number[] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'session.state' && e.payload.state === 'idle' ? [e.seq] : [],
  );

const setup = async (env: NodeJS.ProcessEnv = {}) => {
  const waits = createSessionWaits();
  const h = await sessionHarness(
    env,
    undefined,
    undefined,
    undefined,
    () => ({ settleMs: 500, waits }),
    waits.observe,
  );
  h.sessions.create({ ...h.sessions.get('s1'), session: 'mgr', worktree: '/w/mgr', manager: true });
  const handle = createControlHandler({
    log: h.log,
    sessions: h.sessions,
    asks: createAskRegistry(),
    waits,
    supervisor: () => h.supervisor,
    emit: waits.observe,
    attachments: { offer: unused, remove: () => Promise.resolve(), markSent: () => {} },
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: unused,
    archiveSession: () => Promise.resolve(),
    clearSession: () => Promise.resolve({ seq: 1 }),
    renameSession: () => {
      throw new Error('unused');
    },
    getAgents: () => [],
  });
  const send = async (text: string): Promise<number> => {
    const sent = await handle({ type: 'session.send', session: 'mgr', target: 's1', text });
    return (sent as { seq: number }).seq;
  };
  const wait = (): Promise<WaitAnswer> =>
    handle({
      type: 'session.wait',
      session: 'mgr',
      target: 's1',
      until: 'idle',
    }) as Promise<WaitAnswer>;
  return { h, send, wait };
};

test('send, then wait at once: the wait returns when the turn the send started has ended', async () => {
  const { h, send, wait } = await setup();
  const seq = await send('go');
  // The send has returned with the session already running: the write is not missed.
  expect(h.sessions.get('s1').state).toBe('running');
  const answer = await wait();
  expect(answer).toEqual({
    outcome: 'met',
    text: 'met: s1 is idle with nothing pending\nstate: idle',
  });
  expect(idles(h.emitted)).toHaveLength(1);
  expect(idles(h.emitted)[0]).toBeGreaterThan(seq);
  await h.supervisor.close();
});

test('a write folded into the running turn keeps the wait going past that turn, until the binder lets it go', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { h, send, wait } = await setup({ FLUX_FAKE_HANG_PREFIX: 'also:' });
  await send('go');
  // Sent while the first turn runs; Claude folds it in and starts no turn of its own.
  await send('also: and this');
  const answer = wait();
  let settled = false;
  void answer.then(() => {
    settled = true;
    return settled;
  });
  await until(() => idles(h.emitted).length === 1);
  // Idle, with the folded write still waiting for a turn that may yet take it.
  expect(h.supervisor.inFlight().queued).toHaveLength(1);
  expect(settled).toBe(false);
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  await vi.advanceTimersByTimeAsync(500);
  // The binder took the write as folded into the last turn, logged no event, and said so: the
  // wait is met then, with no timer of its own.
  expect(h.supervisor.inFlight().queued).toEqual([]);
  expect((await answer).outcome).toBe('met');
  expect(error).toHaveBeenCalledWith(expect.stringMatching(/session s1: no turn took message/u));
  error.mockRestore();
  await h.supervisor.close();
});

test('an operator interrupt while a folded write is still pending on an idle session ends the wait', async () => {
  const { h, send, wait } = await setup({ FLUX_FAKE_HANG_PREFIX: 'also:' });
  await send('go');
  await send('also: and this');
  const answer = wait();
  await until(() => idles(h.emitted).length === 1);
  // Idle with the folded write pending, the binder's settle window (500ms here) not yet run out.
  expect(h.supervisor.inFlight().queued).toHaveLength(1);
  h.supervisor.interrupt();
  expect(h.supervisor.inFlight().queued).toEqual([]);
  expect((await answer).outcome).toBe('met');
  await h.supervisor.close();
});
