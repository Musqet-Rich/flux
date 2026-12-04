import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { sessionHarness } from '../test/session-harness.ts';

// Turn provenance (ADR 0042 § 4) through the real supervisor and Claude adapter, the fake agent
// replaying real captures: who each turn is for, logged as `turn.started` at its edge.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const started = (emitted: FluxEvent[]): string[][] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'turn.started' ? [e.payload.provenance ?? []] : [],
  );

const types = (emitted: FluxEvent[]): string[] => emitted.map((e) => e.type);

// A settle window long enough to see a folded write still waiting after its turn's end.
const settle = () => ({ settleMs: 300 });

const compactFixture = fileURLToPath(
  new URL('../test/fixtures/claude/compact-manual.jsonl', import.meta.url),
);

test('each turn edge logs who the turn is for, straight after its state row', async () => {
  const h = await sessionHarness();
  await h.supervisor.send('hi', [], [], null, [], 'operator');
  await until(() => types(h.emitted).includes('turn.ended'));
  await h.supervisor.send('more', [], [], null, [], { manager: 'm1' });
  await until(() => types(h.emitted).filter((t) => t === 'turn.ended').length === 2);
  expect(started(h.emitted)).toEqual([['operator'], ['manager:m1']]);
  expect(types(h.emitted).slice(0, 3)).toEqual(['msg.user', 'session.state', 'turn.started']);
  expect(h.supervisor.unconsumed()).toBe(false);
  expect(h.supervisor.provenance()).toEqual([]);
  await h.supervisor.close();
});

test('a write during a running turn joins it, starts nothing, and is settled by the binder', async () => {
  const h = await sessionHarness(
    { FLUX_FAKE_HANG_PREFIX: 'go' },
    undefined,
    undefined,
    undefined,
    settle,
  );
  await h.supervisor.send('go', [], [], null, [], 'operator');
  await h.supervisor.send('also', [], [], null, [], { manager: 'm1' });
  expect(h.supervisor.provenance()).toEqual(['manager:m1', 'operator']);
  expect(h.supervisor.unconsumed()).toBe(true);
  await until(() => h.supervisor.state() === 'idle');
  expect(started(h.emitted)).toEqual([['operator']]);
  expect(h.supervisor.provenance()).toEqual([]);
  // Claude may yet run it as a turn of its own, until the settle window shows it folded.
  expect(h.supervisor.unconsumed()).toBe(true);
  await until(() => !h.supervisor.unconsumed());
  await h.supervisor.close();
});

test("the agent's own /compact adds nothing to the turn it is sent in, and its own is self", async () => {
  const env = { FLUX_FAKE_FIXTURE: compactFixture, FLUX_FAKE_BY_KIND: '1' };
  const h = await sessionHarness({ ...env, FLUX_FAKE_HANG_PREFIX: 'go' });
  await h.supervisor.send('go', [], [], null, [], { manager: 'm1' });
  await h.supervisor.compact('keep the plan');
  expect(h.supervisor.provenance()).toEqual(['manager:m1']);
  // Its own turn opens with the compaction's lines and takes it.
  await until(() => h.supervisor.state() === 'idle');
  expect(types(h.emitted)).toContain('compact.boundary');
  expect(started(h.emitted)).toEqual([['manager:m1'], ['self']]);
  expect(h.supervisor.unconsumed()).toBe(false);
  await h.supervisor.close();
});

test('a /compact the agent sends while idle starts a self turn', async () => {
  const env = { FLUX_FAKE_FIXTURE: compactFixture, FLUX_FAKE_BY_KIND: '1' };
  const h = await sessionHarness(env);
  await h.supervisor.compact();
  await until(() => types(h.emitted).includes('turn.ended'));
  expect(started(h.emitted)).toEqual([['self']]);
  await h.supervisor.close();
});

test('an operator interrupt makes the turn theirs and discards what was sent', async () => {
  const h = await sessionHarness({ FLUX_FAKE_HANG_PREFIX: 'go' });
  await h.supervisor.send('go', [], [], null, [], { manager: 'm1' });
  await h.supervisor.send('go on', [], [], null, [], 'wake');
  h.supervisor.interrupt();
  expect(h.supervisor.provenance()).toEqual(['manager:m1', 'operator', 'wake']);
  expect(h.supervisor.unconsumed()).toBe(false);
  await until(() => h.supervisor.state() === 'ended');
  expect(h.supervisor.provenance()).toEqual([]);
  expect(started(h.emitted)).toEqual([['manager:m1']]);
  await h.supervisor.close();
});
