import type { SessionState } from '@flux/protocol';

import type { SendFrom } from './supervisor-types.ts';

// Turn provenance (ADR 0042 § 4): who each turn is for. Every write is tagged with its source,
// `operator`, `manager:<session>`, `wake` or `self` (the daemon's own sends), and a turn's
// provenance is the set of sources of the writes it takes, logged on its `turn.started`.
//
// A write that starts a turn gives it its source. A write sent while a turn runs joins that turn,
// since Claude folds it into the running turn (fixtures/claude/README-routing.md). At a turn edge
// (`idle` or `ended` to `running`) the turn takes every write not yet consumed, so one sent between
// turns is never lost from the provenance. The agent's own `flux_compact` `/compact` is the
// exception: it joins no turn but the one it starts, whose provenance is `{self}`.
//
// A write is consumed once a `turn.started` carried it or, folded into a running turn, once that
// turn ends. A `/compact` is consumed by the next turn to open, and a write queued behind it waits
// for the turn after. A process exit, a close or an operator interrupt discards whatever is left,
// since no process remains to take it.

// `folded`: started a turn or joined the running one, so that turn's end consumes it; `next`: sent
// between turns, for the next turn to start; `compact`: the agent's own `/compact`.
interface PendingWrite {
  source: string;
  kind: 'folded' | 'next' | 'compact';
}

export interface Provenance {
  // The running (or starting) turn's sources; empty between turns.
  turn: Set<string>;
  // Writes no turn has consumed yet, oldest first.
  unconsumed: PendingWrite[];
}

interface ProvenanceState {
  state: SessionState;
  provenance: Provenance;
}

const fresh = (): Provenance => ({ turn: new Set(), unconsumed: [] });

const sourceOf = (from: SendFrom): string => {
  if (typeof from === 'object') return `manager:${from.manager}`;
  return from === 'other' ? 'self' : from;
};

const listed = (turn: Set<string>): string[] => [...turn].toSorted();

const isCompact = (write: PendingWrite): boolean => write.kind === 'compact';

// A write delivered to the agent; `starts` when it starts a turn of its own (supervisor-turns.ts),
// `compact` for the agent's own `flux_compact`.
const wrote = (ctx: ProvenanceState, from: SendFrom, starts: boolean, compact = false): void => {
  const p = ctx.provenance;
  const source = sourceOf(from);
  if (starts) {
    p.turn = new Set([source]);
    p.unconsumed.push({ source, kind: 'folded' });
    return;
  }
  if (compact) {
    p.unconsumed.push({ source, kind: 'compact' });
    return;
  }
  const running = ctx.state === 'running' || ctx.state === 'waiting_user';
  if (running) p.turn.add(source);
  p.unconsumed.push({ source, kind: running ? 'folded' : 'next' });
};

// A turn edge. A `/compact` that is next in line starts this turn, `{self}`; otherwise the turn
// takes every write left but the `/compact`. Returns what its `turn.started` carries.
const edge = (ctx: ProvenanceState): string[] => {
  const p = ctx.provenance;
  const [first] = p.unconsumed;
  if (p.turn.size === 0 && first !== undefined && isCompact(first)) {
    p.turn = new Set(['self']);
    p.unconsumed.shift();
    return listed(p.turn);
  }
  for (const write of p.unconsumed) if (!isCompact(write)) p.turn.add(write.source);
  p.unconsumed = p.unconsumed.filter((w) => isCompact(w));
  return listed(p.turn);
};

// A turn's first line takes a `/compact` waiting; the turn is the compaction's own, `{self}`, when
// it opens with the compaction's lines and no write started it.
const opened = (ctx: ProvenanceState, compacting: boolean): void => {
  const p = ctx.provenance;
  const at = p.unconsumed.findIndex((w) => isCompact(w));
  if (at === -1) return;
  p.unconsumed.splice(at, 1);
  if (compacting && p.turn.size === 0) p.turn = new Set(['self']);
};

// A `turn.ended`: the writes folded into the turn are consumed.
const ended = (ctx: ProvenanceState): void => {
  const p = ctx.provenance;
  p.turn = new Set();
  p.unconsumed = p.unconsumed.filter((w) => w.kind !== 'folded');
};

// The operator stopped the turn: it counts as theirs, and nothing sent is taken now.
const interrupted = (ctx: ProvenanceState): void => {
  ctx.provenance.turn.add('operator');
  ctx.provenance.unconsumed = [];
};

// The process is gone (an exit or a close): nothing is pending and no turn runs.
const discard = (ctx: ProvenanceState): void => {
  ctx.provenance = fresh();
};

const hasUnconsumed = (ctx: ProvenanceState): boolean => ctx.provenance.unconsumed.length > 0;

const current = (ctx: ProvenanceState): string[] => listed(ctx.provenance.turn);

export const turnProvenance: {
  fresh: typeof fresh;
  sourceOf: typeof sourceOf;
  wrote: typeof wrote;
  edge: typeof edge;
  opened: typeof opened;
  ended: typeof ended;
  interrupted: typeof interrupted;
  discard: typeof discard;
  hasUnconsumed: typeof hasUnconsumed;
  current: typeof current;
} = { fresh, sourceOf, wrote, edge, opened, ended, interrupted, discard, hasUnconsumed, current };
