import { afterEach, expect, test, vi } from 'vitest';

import { prControlRig } from '../../test/pr-control-rig.ts';
import { controlRestartRig } from '../../test/control-restart-rig.ts';
import { controlLost } from '../control-lost.ts';
import type { PrAnswer } from '../pr-control.ts';
import { prToolsText } from '../pr-tools-text.ts';
import { waitAgain } from '../wait-again.ts';
import type { PiExtensionApi } from './flux-pi-extension.ts';
import fluxPiExtension from './flux-pi-extension.ts';

// A daemon restart under a pi tool call, as flux-mcp-reconnect.test.ts has it for flux-mcp: the
// real pi extension over a real control socket that closes mid-call and listens again. pi carries
// the floor and PR tools only, so flux_pr_wait is its one wait. The "not back in time" and
// abort-during-backoff paths run the backoff on a fake clock.

type Tool = Parameters<PiExtensionApi['registerTool']>[0];
const savedEnv = { ...process.env };
const { clock } = waitAgain;
const realSleep = clock.sleep;

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  process.env = { ...savedEnv };
});

const tool = (name: string): Tool => {
  const registered: Record<string, Tool> = {};
  fluxPiExtension({
    registerTool: (definition) => {
      registered[definition.name] = definition;
    },
  });
  return registered[name] ?? expect.unreachable(`${name} is not registered`);
};

const prDaemon = async () => {
  const rig = await controlRestartRig.prDaemon();
  process.env['FLUX_CONTROL_SOCKET'] = rig.daemon.path;
  process.env['FLUX_SESSION'] = 's1';
  return rig;
};

const text = (value: string) => ({ content: [{ type: 'text', text: value }], details: {} });

test('flux_pr_wait cut off by a restart asks the next daemon again and returns its answer', async () => {
  const { h, daemon } = await prDaemon();
  const args = { pr: 'o/r#7', until: 'merged', timeoutMinutes: 20 };
  const waiting = tool('flux_pr_wait').execute('t', args, new AbortController().signal);
  const first = await daemon.arrival(0);
  await daemon.stop();
  await daemon.start();
  const second = await daemon.arrival(1);
  expect(second.request).toMatchObject({ ...first.request, timeoutMs: expect.any(Number) });
  await prControlRig.settle();
  await h.poller.tick();
  h.github.set('o/r#7', { state: 'MERGED' });
  await prControlRig.settle();
  await h.poller.tick();
  const answer = (await second.answer) as PrAnswer;
  expect(answer.outcome).toBe('met');
  expect(await waiting).toEqual(text(prToolsText(answer, 'merged')));
  await daemon.stop();
});

test('flux_pr_wait whose daemon is not back within its timeout says to call again', async () => {
  let now = 0;
  vi.spyOn(clock, 'now').mockImplementation(() => now);
  vi.spyOn(clock, 'sleep').mockImplementation((ms) => {
    now += ms;
    return Promise.resolve();
  });
  const { daemon } = await prDaemon();
  const args = { pr: 'o/r#7', until: 'merged', timeoutMinutes: 1 };
  const waiting = tool('flux_pr_wait').execute('t', args);
  await daemon.arrival(0);
  await daemon.stop();
  expect(await waiting).toEqual(text(controlLost.interrupted('flux_pr_wait')));
  expect(now).toBe(60_000);
});

test("aborting pi's turn during the backoff ends the wait at once, with no timer left", async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const sleeping = Promise.withResolvers<number>();
  vi.spyOn(clock, 'sleep').mockImplementation((ms, signal) => {
    sleeping.resolve(ms);
    return realSleep(ms, signal);
  });
  const { daemon } = await prDaemon();
  const turn = new AbortController();
  const args = { pr: 'o/r#7', until: 'merged' };
  const waiting = tool('flux_pr_wait').execute('t', args, turn.signal);
  await daemon.arrival(0);
  await daemon.stop();
  expect(await sleeping.promise).toBe(250);
  turn.abort();
  await expect(waiting).rejects.toThrow('aborted by the operator');
  expect(vi.getTimerCount()).toBe(0);
  expect(daemon.count()).toBe(1);
});

test.each([
  ['flux_notify', { summary: 'half way', level: 'info' }],
  ['flux_ask', { question: 'Deploy now?' }],
])(
  '%s cut off by a restart says the daemon went and the call may not have landed, and is not retried',
  async (name, args) => {
    // A daemon that never answers: only the restart ends the call.
    const daemon = await controlRestartRig.daemon(() => new Promise(() => {}));
    process.env['FLUX_CONTROL_SOCKET'] = daemon.path;
    process.env['FLUX_SESSION'] = 's1';
    const call = tool(name).execute('t', args, new AbortController().signal);
    await daemon.arrival(0);
    await daemon.stop();
    await expect(call).rejects.toThrow(controlLost.dropped().message);
    await daemon.start();
    expect(daemon.count()).toBe(1);
    await daemon.stop();
  },
);
