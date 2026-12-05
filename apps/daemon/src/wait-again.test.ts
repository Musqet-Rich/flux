import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { controlRestartRig } from '../test/control-restart-rig.ts';
import { sessionWaitRig } from '../test/session-wait-rig.ts';
import { controlLost } from './control-lost.ts';
import { managerWaitTool } from './manager-wait-tool.ts';
import { mcpControl } from './mcp-control.ts';
import { prTools } from './pr-tools.ts';
import { waitAgain } from './wait-again.ts';

// The flux-mcp side of a wait carried across a daemon restart (wait-again.ts), in process so its
// backoff runs on a fake clock: the tools as flux-mcp.ts calls them, over the real control client
// against a real control socket that closes mid-wait. flux-mcp-reconnect.test.ts runs the binary
// through a restart the daemon comes back from.

const { clock } = waitAgain;
const realSleep = clock.sleep;

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// Time stands still but for the backoff, which passes at once, and what a test passes itself;
// each sleep is recorded.
const fakeClock = (): { slept: number[]; pass: (ms: number) => void } => {
  const slept: number[] = [];
  let now = 0;
  vi.spyOn(clock, 'now').mockImplementation(() => now);
  vi.spyOn(clock, 'sleep').mockImplementation((ms) => {
    slept.push(ms);
    now += ms;
    return Promise.resolve();
  });
  return {
    slept,
    pass: (ms) => {
      now += ms;
    },
  };
};

// Doubling from a quarter second to five, then five at a time to the minute's end.
const minuteOfBackoff = [
  250,
  500,
  1000,
  2000,
  4000,
  ...Array.from({ length: 10 }, () => 5000),
  2250,
];

test('flux_pr_wait whose daemon is not back within its timeout says to call again', async () => {
  const { slept } = fakeClock();
  const { daemon } = await controlRestartRig.prDaemon();
  const call = prTools.call(mcpControl(daemon.path), 's1');
  const waiting = call('flux_pr_wait', { pr: 'o/r#7', until: 'merged', timeoutMinutes: 1 });
  await daemon.arrival(0);
  await daemon.stop();
  expect(await waiting).toBe(controlLost.interrupted('flux_pr_wait'));
  expect(slept).toEqual(minuteOfBackoff);
  expect(daemon.count()).toBe(1);
});

test('flux_session_wait whose daemon is not back within its timeout says to call again', async () => {
  const { slept } = fakeClock();
  const rig = sessionWaitRig.setup();
  const daemon = await controlRestartRig.daemon(rig.handle);
  const input = { target: 'kid', until: 'idle', timeoutMinutes: 1 };
  const waiting = managerWaitTool.call(mcpControl(daemon.path), 'mgr', input);
  await daemon.arrival(0);
  await daemon.stop();
  expect(await waiting).toBe(controlLost.interrupted('flux_session_wait'));
  expect(slept).toEqual(minuteOfBackoff);
});

test('a wait cancelled during the backoff ends at once, with no timer left and no call again', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const sleeping = Promise.withResolvers<number>();
  vi.spyOn(clock, 'sleep').mockImplementation((ms, signal) => {
    sleeping.resolve(ms);
    return realSleep(ms, signal);
  });
  const { daemon } = await controlRestartRig.prDaemon();
  const cancel = new AbortController();
  const call = prTools.call(mcpControl(daemon.path), 's1');
  const waiting = call('flux_pr_wait', { pr: 'o/r#7', until: 'merged' }, cancel.signal);
  await daemon.arrival(0);
  await daemon.stop();
  expect(await sleeping.promise).toBe(250);
  // The daemon's own wait timer went with its connection: only the backoff's is left.
  expect(vi.getTimerCount()).toBe(1);
  cancel.abort();
  await expect(waiting).rejects.toThrow('cancelled');
  expect(vi.getTimerCount()).toBe(0);
  expect(daemon.count()).toBe(1);
});

test('a wait that never reached a daemon fails at once rather than waiting for one', async () => {
  const { slept } = fakeClock();
  const call = prTools.call(mcpControl(join(tmpdir(), 'flux-no-such.sock')), 's1');
  await expect(call('flux_pr_wait', { pr: 'o/r#7', until: 'merged' })).rejects.toThrow(
    'flux daemon unreachable',
  );
  expect(slept).toEqual([]);
});

test('flux_pr_status whose daemon is not back within its 90 seconds says to call again', async () => {
  const { slept } = fakeClock();
  // A daemon that never answers: the status is cut off only by the restart.
  const daemon = await controlRestartRig.daemon(() => new Promise(() => {}));
  const status = prTools.call(mcpControl(daemon.path), 's1')('flux_pr_status', { pr: 'o/r#7' });
  await daemon.arrival(0);
  await daemon.stop();
  expect(await status).toBe(controlLost.interrupted('flux_pr_status'));
  const fives = Array.from({ length: 16 }, () => 5000);
  expect(slept).toEqual([250, 500, 1000, 2000, 4000, ...fives, 2250]);
});

// A call the daemon held for a while before it went, as a wait does.
const droppedAfter = (pass: (ms: number) => void, ms: number) => (): Promise<never> => {
  pass(ms);
  return Promise.reject(controlLost.dropped());
};

test('each re-issue carries what is left of the first budget, not a fresh one', async () => {
  const { pass } = fakeClock();
  const control = vi
    .fn<ReturnType<typeof mcpControl>>()
    .mockImplementationOnce(droppedAfter(pass, 5 * 60_000))
    .mockImplementationOnce(droppedAfter(pass, 60_000))
    .mockResolvedValueOnce('answer');
  const first = { type: 'pr.wait', timeoutMs: 20 * 60_000 };
  const again = (asked: { timeoutMs: number; since: number }) => ({ ...first, ...asked });
  const answered = await waitAgain.run(control, { first, again }, 20 * 60_000);
  expect(answered).toEqual({ result: 'answer' });
  expect(control.mock.calls.map(([request]) => request)).toEqual([
    first,
    { ...first, timeoutMs: 20 * 60_000 - 5 * 60_000 - 250, since: 0 },
    { ...first, timeoutMs: 20 * 60_000 - 5 * 60_000 - 250 - 60_000 - 500, since: 0 },
  ]);
});

test('a re-issued flux_pr_status asks for no more than what is left of its 90 seconds', async () => {
  const { pass } = fakeClock();
  const control = vi
    .fn<ReturnType<typeof mcpControl>>()
    .mockImplementationOnce(droppedAfter(pass, 60_000))
    .mockResolvedValueOnce({ repo: 'o/r', number: 7, outcome: 'pending', sighting: null });
  await prTools.call(control, 's1')('flux_pr_status', { pr: 'o/r#7' });
  expect(control.mock.calls[1]?.[0]).toEqual({
    type: 'pr.status',
    session: 's1',
    repo: 'o/r',
    number: 7,
    timeoutMs: 90_000 - 60_000 - 250,
  });
});

test('a re-issue that fails to connect for a reason other than a daemon not up yet is final', async () => {
  const { slept } = fakeClock();
  const denied = { name: 'Error', message: 'connect EACCES', code: 'EACCES' };
  const control = vi
    .fn<ReturnType<typeof mcpControl>>()
    .mockRejectedValueOnce(controlLost.dropped())
    .mockRejectedValueOnce(controlLost.unreachable(denied));
  const first = { type: 'pr.wait' };
  const calls = { first, again: () => ({ ...first }) };
  await expect(waitAgain.run(control, calls, 60_000)).rejects.toThrow('connect EACCES');
  expect(slept).toEqual([250]);
});
