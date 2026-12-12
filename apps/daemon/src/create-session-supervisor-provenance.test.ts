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

// Which turn each row is for is the table's (create-session-supervisor-provenance-turns.test.ts);
// these are where a row sits and what the supervisor answers between them.

test('a turn edge logs its row straight after its state row, and nothing is left after', async () => {
  const h = await sessionHarness();
  await h.supervisor.send('hi', [], [], null, [], 'operator');
  await until(() => types(h.emitted).includes('turn.ended'));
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

// ADR 0058: a background PR wait's end is its own source, never `self`, and joins a running turn
// on a folding harness as a manager's send does.
test("a background PR wait's send is the `pr` source, alone or folded into a running turn", async () => {
  const alone = await sessionHarness();
  await alone.supervisor.send('merged', [], [], null, [], 'pr');
  await until(() => types(alone.emitted).includes('turn.ended'));
  expect(started(alone.emitted)).toEqual([['pr']]);
  await alone.supervisor.close();
  const h = await sessionHarness({ FLUX_FAKE_HANG_PREFIX: 'go' });
  await h.supervisor.send('go', [], [], null, [], 'operator');
  await h.supervisor.send('merged', [], [], null, [], 'pr');
  expect(h.supervisor.provenance()).toEqual(['operator', 'pr']);
  await until(() => h.supervisor.state() === 'idle');
  await h.supervisor.close();
});

// ADR 0059: a local script's `flux send` is its own source too, never `self`.
test("a local script's send is the `script` source", async () => {
  const h = await sessionHarness();
  await h.supervisor.send('disk 91%', [], [], null, [], 'script');
  await until(() => types(h.emitted).includes('turn.ended'));
  expect(started(h.emitted)).toEqual([['script']]);
  await h.supervisor.close();
});

test("the agent's own /compact adds nothing to the turn it is sent in, and its own is self", async () => {
  const env = { FLUX_FAKE_FIXTURE: compactFixture, FLUX_FAKE_BY_KIND: '1' };
  const h = await sessionHarness({ ...env, FLUX_FAKE_HANG_PREFIX: 'go' });
  await h.supervisor.send('go', [], [], null, [], { manager: 'm1' });
  await h.supervisor.compact('keep the plan');
  expect(h.supervisor.provenance()).toEqual(['manager:m1']);
  expect(h.supervisor.unconsumed()).toBe(true);
  // The calling turn is pausing to compact, so the report gate passes it (ADR 0055).
  expect(h.supervisor.compacting()).toBe(true);
  // Its own lines take it (here inside the calling turn, which the fake leaves unanswered).
  await until(() => types(h.emitted).includes('compact.boundary'));
  await until(() => h.supervisor.state() === 'idle');
  expect([h.supervisor.unconsumed(), h.supervisor.compacting()]).toEqual([false, false]);
  await h.supervisor.close();
});

// The hung turn never opens, so the stop waits out a short grace for it.
const grace = () => ({ interruptGraceMs: 50 });

test('an operator interrupt makes the turn theirs and discards what was sent', async () => {
  const h = await sessionHarness(
    { FLUX_FAKE_HANG_PREFIX: 'go' },
    undefined,
    undefined,
    undefined,
    grace,
  );
  await h.supervisor.send('go', [], [], null, [], { manager: 'm1' });
  await h.supervisor.send('go on', [], [], null, [], { manager: 'm2' });
  h.supervisor.interrupt();
  expect(h.supervisor.provenance()).toEqual(['manager:m1', 'manager:m2', 'operator']);
  expect(h.supervisor.unconsumed()).toBe(false);
  await until(() => h.supervisor.state() === 'ended');
  expect(h.supervisor.provenance()).toEqual([]);
  expect(started(h.emitted)).toEqual([['manager:m1']]);
  await h.supervisor.close();
});
