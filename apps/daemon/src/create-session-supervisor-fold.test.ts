import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { nudgeHarness, nudgeSettings } from '../test/nudge-harness.ts';

// A nudge sequence's failure reaches the phone however its process goes (ADR 0042 § 20), through
// the real supervisor and the fake agent replaying a real capture: folded into the exchange's idle
// push when the held writes go out after it, and pushed on its own when no idle push will come.
// Each step's limit is the step's own, and a read skips only the nudge and compact turns.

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

const setup = async (env: NodeJS.ProcessEnv) => {
  const limits = { stepMs: 1000, commandMs: 30_000 };
  const h = await nudgeHarness('compact-manual', env, nudgeSettings, { limits });
  const idles = (): number => states(h.emitted).filter((s) => s === 'idle').length;
  const send = (text: string) => h.supervisor.send(text, [], [], null, [], 'operator');
  return { ...h, idles, send };
};

const crashed = 'Compaction failed (the agent crashed). Context is 20k tokens.';
const limited = "Compaction failed (the daemon's 10-minute limit). Context is 20k tokens.";

// The operator's write is held; the compaction step ends as `env` makes it, and the held write
// still goes, carrying the failure in its idle push.
const heldThrough = async (env: NodeJS.ProcessEnv): Promise<Awaited<ReturnType<typeof setup>>> => {
  const h = await setup(env);
  await h.send('go');
  await until(() => h.idles() === 1);
  await h.send('carry on');
  await until(() => h.idles() === 2);
  expect(h.sent().at(-1)).toBe('carry on');
  expect(h.pushes).toEqual([]);
  return h;
};

test("a crash in the compact step, with the operator's write held, is folded into the idle push", async () => {
  const h = await heldThrough({ FLUX_FAKE_EXIT_PREFIX: '/compact' });
  expect(h.tracker()?.idleNote('s1')).toEqual({ text: crashed, force: true });
  await h.supervisor.close();
});

test("the compact step's limit, with the operator's write held, is folded into the idle push", async () => {
  const h = await heldThrough({ FLUX_FAKE_HANG_PREFIX: '/compact' });
  expect(h.tracker()?.idleNote('s1')).toEqual({ text: limited, force: true });
  await h.supervisor.close();
});

test('a crash after the nudge step ran past its limit is named a crash, not the limit', async () => {
  const h = await heldThrough({
    FLUX_FAKE_HANG_PREFIX: 'Flux:',
    FLUX_FAKE_EXIT_PREFIX: '/compact',
  });
  expect(h.tracker()?.idleNote('s1')).toEqual({ text: crashed, force: true });
  await h.supervisor.close();
});

// A turn the session started itself runs the sequence with nothing held; when the compaction step
// ends the process too, no idle push follows, so the failure is pushed on its own.
const selfStarted = async (env: NodeJS.ProcessEnv): Promise<Awaited<ReturnType<typeof setup>>> => {
  const h = await setup({ FLUX_FAKE_SELF_TURNS: '1', ...env });
  await h.send('go');
  await until(() => states(h.emitted).at(-1) === 'ended');
  expect(h.tracker()?.idleNote('s1')).toBeNull();
  return h;
};

test('a crash in a self-started sequence pushes the failure on its own', async () => {
  const h = await selfStarted({ FLUX_FAKE_EXIT_PREFIX: '/compact' });
  expect(h.pushes).toEqual([{ session: 's1', type: 'context-red', summary: crashed }]);
});

test("a self-started sequence's compact limit pushes the failure on its own", async () => {
  const h = await selfStarted({ FLUX_FAKE_HANG_PREFIX: '/compact' });
  expect(h.pushes).toEqual([{ session: 's1', type: 'context-red', summary: limited }]);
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

// The compaction failed with the operator's write held, so its push waits in the batch's idle
// push; the batch's turn never ends on its own.
const batchHanging = async (): Promise<Awaited<ReturnType<typeof setup>>> => {
  const h = await setup({ FLUX_FAKE_EXIT_PREFIX: '/compact', FLUX_FAKE_HANG_PREFIX: 'carry on' });
  await h.send('go');
  await until(() => h.idles() === 1);
  await h.send('carry on');
  await until(() => h.sent().filter((t) => t === 'carry on').length === 1);
  return h;
};

test('an interrupt during the batch drops the folded failure: the operator stopped it themselves', async () => {
  const h = await batchHanging();
  h.supervisor.interrupt();
  await until(() => states(h.emitted).at(-1) === 'ended');
  expect(h.pushes).toEqual([]);
  expect(h.tracker()?.idleNote('s1')).toBeNull();
});

test('a close during the batch (a restart, archive or daemon stop) pushes the folded failure alone', async () => {
  const h = await batchHanging();
  await h.supervisor.close();
  expect(h.pushes).toEqual([{ session: 's1', type: 'context-red', summary: crashed }]);
  expect(h.tracker()?.idleNote('s1')).toBeNull();
});

test('a crash during the batch pushes the folded failure on its own', async () => {
  const h = await setup({ FLUX_FAKE_HANG_PREFIX: '/compact', FLUX_FAKE_EXIT_PREFIX: 'carry on' });
  await h.send('go');
  await until(() => h.idles() === 1);
  await h.send('carry on');
  await until(() => states(h.emitted).at(-1) === 'ended');
  expect(h.pushes).toEqual([{ session: 's1', type: 'context-red', summary: limited }]);
});
