import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { nudgeHarness, nudgeSettings } from '../test/nudge-harness.ts';

// A nudge sequence's failure reaches the router once however its process goes (ADR 0042 § 20),
// through the real supervisor and the fake agent replaying a real capture, and nothing is pushed
// (ADR 0060 § 1). Each step's limit is the step's own, and a read skips only the nudge and compact
// turns.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const states = (emitted: FluxEvent[]): string[] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'session.state' ? [e.payload.state] : [],
  );

// The batch turn the fake hangs never opens, so an interrupt of it waits a short grace for it.
const setup = async (env: NodeJS.ProcessEnv) => {
  const limits = { stepMs: 1000, commandMs: 30_000 };
  const times = { limits, interruptGraceMs: 50 };
  const h = await nudgeHarness('compact-manual', env, nudgeSettings, times);
  const idles = (): number => states(h.emitted).filter((s) => s === 'idle').length;
  const send = (text: string) => h.supervisor.send(text, [], [], null, [], 'operator');
  return { ...h, idles, send };
};

// The sequence's failures offered to the router: session, level, size, failed.
const failures = (routed: [string, string, number, boolean][]) =>
  routed.filter(([, , , failed]) => failed);

// At the size last read: the nudge turn's reading when it ended, else the first turn's.
const failed = [['s1', 'high', 19_535, true]];
const failedAfterNudge = [['s1', 'high', 19_996, true]];

// The operator's write is held; the compaction step ends as `env` makes it, and the held write
// still goes.
const heldThrough = async (env: NodeJS.ProcessEnv): Promise<Awaited<ReturnType<typeof setup>>> => {
  const h = await setup(env);
  await h.send('go');
  await until(() => h.idles() === 1);
  await h.send('carry on');
  await until(() => h.idles() === 2);
  expect(h.sent().at(-1)).toBe('carry on');
  return h;
};

test("a crash in the compact step, with the operator's write held, is a failure", async () => {
  const h = await heldThrough({ FLUX_FAKE_EXIT_PREFIX: '/compact' });
  expect(failures(h.routed)).toEqual(failedAfterNudge);
  await h.supervisor.close();
});

test("the compact step's limit, with the operator's write held, is a failure", async () => {
  const h = await heldThrough({ FLUX_FAKE_HANG_PREFIX: '/compact' });
  expect(failures(h.routed)).toEqual(failedAfterNudge);
  await h.supervisor.close();
});

test('a crash after the nudge step ran past its limit is a failure once', async () => {
  const h = await heldThrough({
    FLUX_FAKE_HANG_PREFIX: 'Flux:',
    FLUX_FAKE_EXIT_PREFIX: '/compact',
  });
  expect(failures(h.routed)).toEqual(failed);
  await h.supervisor.close();
});

// A turn the session started itself runs the sequence with nothing held, and the compaction step
// ends the process too.
const selfStarted = async (env: NodeJS.ProcessEnv): Promise<Awaited<ReturnType<typeof setup>>> => {
  const h = await setup({ FLUX_FAKE_SELF_TURNS: '1', ...env });
  await h.send('go');
  await until(() => states(h.emitted).at(-1) === 'ended');
  return h;
};

test('a crash in a self-started sequence is a failure', async () => {
  const h = await selfStarted({ FLUX_FAKE_EXIT_PREFIX: '/compact' });
  expect(failures(h.routed)).toEqual(failed);
});

test("a self-started sequence's compact limit is a failure", async () => {
  const h = await selfStarted({ FLUX_FAKE_HANG_PREFIX: '/compact' });
  expect(failures(h.routed)).toEqual(failed);
});

// Which of `seqs` a read skips (manager-control.ts), and the seqs of rows of a type.
const skippedOf = (skips: [number, number][], seqs: number[]): number[] =>
  seqs.filter((seq) => skips.some(([from, to]) => seq >= from && seq <= to));

const seqsOf = (emitted: FluxEvent[], type: string): number[] =>
  emitted.filter((e) => e.type === type).map((e) => e.seq);

test("a write held during the notes turn, and the held writes' reply, stay readable", async () => {
  const h = await setup({ FLUX_FAKE_HANG_PREFIX: 'Flux:' });
  await h.send('go');
  await until(() => h.idles() === 1);
  const first = await h.send('carry on');
  await until(() => h.sent().length === 2);
  const second = await h.send('and this');
  await until(() => h.idles() === 2);
  const skips = h.held.skips('s1');
  const replies = seqsOf(h.emitted, 'msg.assistant');
  expect(skippedOf(skips, [first, second, ...replies.slice(-1)])).toEqual([]);
  // Of the rows the operator did not write, the nudge and `/compact` ones are skipped.
  const users = seqsOf(h.emitted, 'msg.user');
  expect(skippedOf(skips, users)).toEqual(users.slice(2).filter((seq) => seq !== second));
  await h.supervisor.close();
});

// The compaction failed with the operator's write held: the failure is offered as the step ends,
// before the batch's turn, so however the batch ends it is offered once.
const batchFailed = async (env: NodeJS.ProcessEnv): Promise<Awaited<ReturnType<typeof setup>>> => {
  const h = await setup(env);
  await h.send('go');
  await until(() => h.idles() === 1);
  await h.send('carry on');
  await until(() => h.sent().filter((t) => t === 'carry on').length === 1);
  expect(failures(h.routed)).toEqual(failedAfterNudge);
  return h;
};

test('an interrupt during the batch adds nothing', async () => {
  const h = await batchFailed({
    FLUX_FAKE_EXIT_PREFIX: '/compact',
    FLUX_FAKE_HANG_PREFIX: 'carry on',
  });
  h.supervisor.interrupt();
  await until(() => states(h.emitted).at(-1) === 'ended');
  expect(failures(h.routed)).toEqual(failedAfterNudge);
});

test('a crash during the batch adds nothing', async () => {
  const h = await batchFailed({
    FLUX_FAKE_HANG_PREFIX: '/compact',
    FLUX_FAKE_EXIT_PREFIX: 'carry on',
  });
  await until(() => states(h.emitted).at(-1) === 'ended');
  expect(failures(h.routed)).toEqual(failedAfterNudge);
});
