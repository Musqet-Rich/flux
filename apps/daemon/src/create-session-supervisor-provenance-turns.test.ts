import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { nudgeHarness } from '../test/nudge-harness.ts';
import { piHarness } from '../test/pi-harness.ts';
import { sessionHarness } from '../test/session-harness.ts';
import type { SendFrom } from './supervisor-types.ts';

// Turn provenance (ADR 0042 § 4) through the real supervisor and adapters, the fake agents
// replaying real captures: every case so far, each turn logging exactly one `turn.started`, before
// its `turn.ended`, with the sources it is for.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const turnRows = (emitted: FluxEvent[]): string[] =>
  emitted.flatMap((e) =>
    e.parent === undefined && (e.type === 'turn.started' || e.type === 'turn.ended')
      ? [e.type]
      : [],
  );

const started = (emitted: FluxEvent[]): string[][] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'turn.started' ? [e.payload.provenance ?? []] : [],
  );

const taken = (emitted: FluxEvent[]): number[][] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'turn.started' ? [e.payload.writes ?? []] : [],
  );

const seqOf = (emitted: FluxEvent[], text: string): number[] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'msg.user' && e.payload.text === text ? [e.seq] : [],
  );

const ends = (emitted: FluxEvent[]): number =>
  emitted.filter((e) => e.type === 'turn.ended' && e.parent === undefined).length;

const fixture = (name: string): string =>
  fileURLToPath(new URL(`../test/fixtures/claude/${name}.jsonl`, import.meta.url));

const byKind = (name: string, env: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  FLUX_FAKE_FIXTURE: fixture(name),
  FLUX_FAKE_BY_KIND: '1',
  ...env,
});

interface Run {
  emitted: FluxEvent[];
  close: () => Promise<void>;
}

const m1 = { manager: 'm1' };

// The operator's turn, played whole, then the agent's own `/compact` sent while it runs, held
// unanswered; the session goes idle and a late answer crosses a stray edge before the compaction's
// lines (the fixture's `/compact`-kind turn, played through the step file) open its turn.
const strayEdge = async (name: string, hang: string, ahead: boolean): Promise<Run> => {
  const steps = join(mkdtempSync(join(tmpdir(), 'flux-steps-')), 'steps');
  const env = byKind(name, { FLUX_FAKE_HANG_PREFIX: hang, FLUX_FAKE_STEP_FILE: steps });
  const h = await sessionHarness(env);
  await h.supervisor.send('go', [], [], null, [], 'operator');
  await Promise.all(ahead ? [h.supervisor.send('W', [], [], null, [], m1)] : []);
  await h.supervisor.compact();
  await until(() => h.supervisor.state() === 'idle');
  h.supervisor.waiting(false);
  appendFileSync(steps, 'open\n');
  appendFileSync(steps, 'close\n');
  await until(() => ends(h.emitted) === 2);
  return { emitted: h.emitted, close: () => h.supervisor.close() };
};

// A nudge sequence: the held writes go after the notes turn and the daemon's own compaction.
const nudged = async (senders: ('operator' | typeof m1)[]): Promise<Run> => {
  const h = await nudgeHarness('compact-manual');
  await h.supervisor.send('Reply with the single word ok.', [], [], null, [], 'operator');
  await until(() => h.supervisor.state() === 'idle');
  // In order, each held as it arrives.
  await senders.reduce<Promise<unknown>>(
    (prior, from, i) => prior.then(() => h.supervisor.send(`write ${i}`, [], [], null, [], from)),
    Promise.resolve(),
  );
  await until(() => ends(h.emitted) === 4);
  return { emitted: h.emitted, close: () => h.supervisor.close() };
};

const scenarios: [string, () => Promise<Run>, string[][]][] = [
  [
    'a write folded into the running turn',
    async () => {
      const h = await sessionHarness({ FLUX_FAKE_HANG_PREFIX: 'go' });
      await h.supervisor.send('go', [], [], null, [], 'operator');
      await h.supervisor.send('also', [], [], null, [], m1);
      await until(() => ends(h.emitted) === 1);
      return { emitted: h.emitted, close: () => h.supervisor.close() };
    },
    [['operator']],
  ],
  [
    'a write sent during a turn that Claude runs as its own turn after it',
    async () => {
      const h = await sessionHarness({ FLUX_FAKE_QUEUE_PREFIX: 'queued:' });
      await h.supervisor.send('go', [], [], null, [], 'operator');
      await h.supervisor.send('queued: A', [], [], null, [], m1);
      await until(() => ends(h.emitted) === 1);
      await h.supervisor.send('B', [], [], null, [], 'operator');
      await until(() => ends(h.emitted) === 3);
      return { emitted: h.emitted, close: () => h.supervisor.close() };
    },
    [['operator'], ['manager:m1', 'operator'], ['operator']],
  ],
  [
    'a pi follow-up that comes as a run of its own',
    async () => {
      const h = await piHarness(['text-reply', 'text-reply']);
      await h.supervisor.send('hi', [], [], null, [], 'operator');
      await h.supervisor.send('and then', [], [], null, [], m1);
      await until(() => ends(h.emitted) === 2);
      await until(() => h.supervisor.state() === 'idle');
      return { emitted: h.emitted, close: () => h.supervisor.close() };
    },
    [['operator'], ['manager:m1']],
  ],
  [
    'a nudge sequence, its turns sent while the session stays running',
    () => nudged(['operator']),
    [['operator'], ['self'], ['self'], ['operator']],
  ],
  [
    'a held batch carrying every sender',
    () => nudged([m1, 'operator']),
    [['operator'], ['self'], ['self'], ['manager:m1', 'operator']],
  ],
  [
    "the agent's own /compact sent while idle",
    async () => {
      const h = await sessionHarness(byKind('compact-manual'));
      await h.supervisor.compact();
      await until(() => ends(h.emitted) === 1);
      return { emitted: h.emitted, close: () => h.supervisor.close() };
    },
    [['self']],
  ],
  [
    "the agent's own /compact sent during a turn",
    async () => {
      const h = await sessionHarness(byKind('compact-manual'));
      await h.supervisor.send('go', [], [], null, [], m1);
      await h.supervisor.compact('keep the plan');
      await until(() => ends(h.emitted) === 2);
      return { emitted: h.emitted, close: () => h.supervisor.close() };
    },
    [['manager:m1'], ['self']],
  ],
  [
    'a /compact sent while a write W waits for its own turn',
    async () => {
      const h = await sessionHarness(byKind('compact-manual', { FLUX_FAKE_QUEUE_PREFIX: 'W' }));
      await h.supervisor.send('go', [], [], null, [], 'operator');
      await h.supervisor.send('W', [], [], null, [], m1);
      await until(() => ends(h.emitted) === 1);
      await until(() => h.supervisor.state() === 'idle');
      await h.supervisor.compact();
      await until(() => ends(h.emitted) === 3);
      return { emitted: h.emitted, close: () => h.supervisor.close() };
    },
    [['operator'], ['manager:m1'], ['self']],
  ],
  [
    'a stray edge with only the /compact waiting',
    () => strayEdge('compact-manual', '/compact', false),
    [['operator'], ['self']],
  ],
  [
    'a stray edge with a write W waiting ahead of the /compact',
    () => strayEdge('compact-manual', 'W|/compact', true),
    [['operator'], ['self']],
  ],
  [
    'a /compact that does nothing',
    async () => {
      const h = await sessionHarness(byKind('compact-no-op'));
      await h.supervisor.send('go', [], [], null, [], 'operator');
      await h.supervisor.compact();
      await until(() => ends(h.emitted) === 2);
      return { emitted: h.emitted, close: () => h.supervisor.close() };
    },
    [['operator'], []],
  ],
  [
    'a /compact that does nothing behind a write folded into the turn it was sent in',
    async () => {
      const h = await sessionHarness(byKind('compact-no-op', { FLUX_FAKE_HANG_PREFIX: 'W' }));
      await h.supervisor.send('go', [], [], null, [], 'operator');
      await h.supervisor.send('W', [], [], null, [], m1);
      await h.supervisor.compact();
      await until(() => ends(h.emitted) === 2);
      return { emitted: h.emitted, close: () => h.supervisor.close() };
    },
    [['operator'], []],
  ],
  [
    'a stray edge before a /compact that does nothing',
    () => strayEdge('compact-no-op', '/compact', false),
    [['operator'], []],
  ],
];

test.each(scenarios)('%s: one turn.started per turn, with its sources', async (_, run, rows) => {
  const { emitted, close } = await run();
  await close();
  expect(started(emitted)).toEqual(rows);
  expect(turnRows(emitted)).toEqual(rows.flatMap(() => ['turn.started', 'turn.ended']));
});

// The agent's own `/compact` (flux_compact) at the end of its turn; a manager writes while the
// compaction's own turn runs, which began with the session idle. Claude reads that write after the
// compaction, as a turn of its own, so the compaction's end is not the manager's turn ending.
const compactingWrite = async (from: SendFrom) => {
  const steps = join(mkdtempSync(join(tmpdir(), 'flux-steps-')), 'steps');
  const env = byKind('compact-manual', {
    FLUX_FAKE_HANG_PREFIX: '/compact',
    FLUX_FAKE_QUEUE_PREFIX: 'M',
    FLUX_FAKE_STEP_FILE: steps,
  });
  const h = await sessionHarness(env);
  await h.supervisor.send('go', [], [], null, [], 'operator');
  await until(() => ends(h.emitted) === 1);
  await h.supervisor.compact();
  appendFileSync(steps, 'open\n');
  await until(() => started(h.emitted).length === 2);
  await h.supervisor.send('M', [], [], null, [], from);
  appendFileSync(steps, 'close\n');
  await until(() => ends(h.emitted) === 2);
  return h;
};

test("a write sent while the compaction's own turn runs starts no turn there and gets the next", async () => {
  const h = await compactingWrite(m1);
  expect(started(h.emitted)).toEqual([['operator'], ['self']]);
  expect(h.supervisor.unconsumed()).toBe(true);
  // The next input lets Claude run the write queued behind the compaction, then its own.
  await h.supervisor.send('later', [], [], null, [], 'operator');
  await until(() => ends(h.emitted) === 4);
  expect(started(h.emitted).slice(0, 3)).toEqual([
    ['operator'],
    ['self'],
    ['manager:m1', 'operator'],
  ]);
  // Each write is taken once: the manager's by the third turn, `later` by the fourth.
  expect(taken(h.emitted).slice(2)).toEqual([seqOf(h.emitted, 'M'), seqOf(h.emitted, 'later')]);
  await h.supervisor.close();
});

test("a wake sent while the compaction's own turn runs is not refused; it waits too", async () => {
  const h = await compactingWrite('wake');
  expect(started(h.emitted)).toEqual([['operator'], ['self']]);
  expect(h.supervisor.unconsumed()).toBe(true);
  // The turn after the compaction carries the wake, which settles its delivery.
  await h.supervisor.send('later', [], [], null, [], 'operator');
  await until(() => ends(h.emitted) === 4);
  expect(started(h.emitted)[2]).toContain('wake');
  await h.supervisor.close();
});
