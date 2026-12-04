import type { SendFrom } from './supervisor-types.ts';

// Turn provenance (ADR 0042 § 4): who each turn is for. Every write is tagged with its sources,
// `operator`, `manager:<session>`, `wake` or `self` (the daemon's own sends), and a turn's
// provenance is the set of sources of the writes it takes, logged on its `turn.started`.
//
// A write that starts a turn gives it its sources. On a harness that folds a write sent while a
// turn runs into that turn (Claude, fixtures/claude/README-routing.md; pi, whose `followUp` run
// goes on inside the Flux turn that ends at `agent_settled`), the write joins it; on one that runs
// it as a turn of its own after (opencode's queued run), it waits for that turn. A turn takes
// its writes once, at its edge (`idle` or `ended` to `running`) or at its first line, whichever
// comes first: the oldest write waiting is its own, and the sources of every other one waiting
// are added too (the safe direction), those staying for the turns after. The agent's own
// `flux_compact` `/compact` joins no turn but its own, whose provenance is `{self}`.
//
// A write is consumed once a turn took it as its own or, folded into a running turn, once that
// turn ends with nothing left pending in the binder (supervisor-turns.ts); with something pending
// it waits, as Claude may yet run it as a turn of its own, until a turn takes it or the binder's
// settle window forgets it. A process exit, a close or an operator interrupt discards whatever is
// left, since no process remains to take it.

// `folded`: started a turn or joined the running one; `next`: waits for a turn of its own;
// `compact`: the agent's own `/compact`.
interface PendingWrite {
  sources: string[];
  kind: 'folded' | 'next' | 'compact';
}

export interface Provenance {
  // Whether the harness folds a write sent mid-turn into the running turn.
  folds: boolean;
  // The running (or starting) turn's sources; empty between turns.
  turn: Set<string>;
  // Whether that turn has taken its writes yet: from then until it ends, a turn is running here,
  // whatever state the session still shows (a turn's end is read before its idle is set).
  taken: boolean;
  // Writes no turn has consumed yet, oldest first.
  unconsumed: PendingWrite[];
}

interface ProvenanceState {
  provenance: Provenance;
}

const fresh = (folds: boolean): Provenance => ({
  folds,
  turn: new Set(),
  taken: false,
  unconsumed: [],
});

const sourceOf = (from: SendFrom): string => {
  if (typeof from === 'object') return `manager:${from.manager}`;
  return from === 'other' ? 'self' : from;
};

const listed = (turn: Set<string>): string[] => [...turn].toSorted();

const isCompact = (write: PendingWrite): boolean => write.kind === 'compact';

// A write delivered to the agent, with every sender it carries (a held batch has several);
// `starts` when it starts a turn of its own (supervisor-turns.ts), `compact` for the agent's own
// `flux_compact`.
const wrote = (ctx: ProvenanceState, froms: SendFrom[], starts: boolean, compact = false): void => {
  const p = ctx.provenance;
  const sources = froms.map((from) => sourceOf(from));
  if (starts) {
    // The binder forgets what was pending (supervisor-turns.ts `markWrite`), and so does this.
    p.turn = new Set(sources);
    p.taken = false;
    p.unconsumed = [...p.unconsumed.filter((w) => isCompact(w)), { sources, kind: 'folded' }];
    return;
  }
  if (compact) {
    p.unconsumed.push({ sources, kind: 'compact' });
    return;
  }
  const joins = p.folds && p.taken;
  for (const source of joins ? sources : []) p.turn.add(source);
  p.unconsumed.push({ sources, kind: joins ? 'folded' : 'next' });
};

// The turn takes its writes: its own (the folded ones and the oldest waiting) are consumed, the
// others waiting add their sources and stay.
const take = (p: Provenance): void => {
  p.taken = true;
  const kept: PendingWrite[] = [];
  let own = true;
  for (const write of p.unconsumed) {
    if (isCompact(write)) kept.push(write);
    else {
      for (const source of write.sources) p.turn.add(source);
      if (write.kind === 'next' && !own) kept.push(write);
      if (write.kind === 'next') own = false;
    }
  }
  p.unconsumed = kept;
};

// A turn the daemon starts while the session is already reported running (a nudge sequence's
// step or held batch), so with no edge: it takes its writes at once. Returns what its
// `turn.started` carries.
const sent = (ctx: ProvenanceState): string[] => {
  take(ctx.provenance);
  return listed(ctx.provenance.turn);
};

// A turn edge. A write that crosses the edge while the agent's own `/compact` is first in
// line (sent after the calling turn ended, before the compaction's first line) is queued behind
// it: this turn is the compaction's, `{self}`, and the write waits for the turn after. With only
// the `/compact` waiting (a stray edge, such as a late answer), the edge takes nothing and logs
// nothing: the compaction's first line does both, so the turn has one `turn.started`. Returns what
// the turn's `turn.started` carries, or null for none.
const edge = (ctx: ProvenanceState): string[] | null => {
  const p = ctx.provenance;
  const [first, ...behind] = p.unconsumed;
  const untaken = !p.taken && p.turn.size === 0;
  if (untaken && first !== undefined && p.unconsumed.every((w) => isCompact(w))) return null;
  const compactFirst = first !== undefined && isCompact(first) && behind.length > 0;
  if (untaken && compactFirst) {
    p.unconsumed.shift();
    p.turn = new Set(['self']);
    p.taken = true;
  }
  if (!p.taken) take(p);
  return listed(p.turn);
};

// A turn's first line. While the agent's own `/compact` waits, wherever it sits (a folded write
// re-marked to wait at a pending end may be ahead of it), a turn that opens with the compaction's
// lines is that compaction's, `{self}`, and true says to log it (a `/compact` turn never shows the
// session running, so it crosses no edge). If its edge has not taken its writes: with the
// `/compact` first in line it is one that did nothing (no compaction lines), which takes nothing
// else, the writes behind it waiting; any other turn takes its writes.
const opened = (ctx: ProvenanceState, compacting: boolean): boolean => {
  const p = ctx.provenance;
  const [first] = p.unconsumed;
  const compactFirst = first !== undefined && isCompact(first);
  const at = p.unconsumed.findIndex((w) => isCompact(w));
  if (at !== -1 && compacting) {
    p.unconsumed.splice(at, 1);
    p.turn = new Set(['self']);
    p.taken = true;
    return true;
  }
  if (p.taken) return false;
  if (compactFirst) {
    p.unconsumed.shift();
    p.taken = true;
    return false;
  }
  take(p);
  return false;
};

// A `turn.ended`. `pending` when the binder still has a write waiting behind the turn: the writes
// folded into it then wait too, since the harness may run one as a turn of its own.
const ended = (ctx: ProvenanceState, pending: boolean): void => {
  const p = ctx.provenance;
  p.turn = new Set();
  p.taken = false;
  p.unconsumed = pending
    ? p.unconsumed.map((w) => (w.kind === 'folded' ? { ...w, kind: 'next' } : w))
    : p.unconsumed.filter((w) => w.kind !== 'folded');
};

// The binder's settle window ran out with no turn: whatever was waiting, the agent's own
// `/compact` included, was folded in or will start nothing.
const settled = (ctx: ProvenanceState): void => {
  ctx.provenance.unconsumed = [];
};

// The operator stopped the turn: it counts as theirs, and nothing sent is taken now.
const interrupted = (ctx: ProvenanceState): void => {
  if (ctx.provenance.taken) ctx.provenance.turn.add('operator');
  ctx.provenance.unconsumed = [];
};

// The process is gone (an exit or a close): nothing is pending and no turn runs.
const discard = (ctx: ProvenanceState): void => {
  ctx.provenance = fresh(ctx.provenance.folds);
};

const hasUnconsumed = (ctx: ProvenanceState): boolean => ctx.provenance.unconsumed.length > 0;

const current = (ctx: ProvenanceState): string[] => listed(ctx.provenance.turn);

export const turnProvenance: {
  fresh: typeof fresh;
  sourceOf: typeof sourceOf;
  wrote: typeof wrote;
  edge: typeof edge;
  sent: typeof sent;
  opened: typeof opened;
  ended: typeof ended;
  settled: typeof settled;
  interrupted: typeof interrupted;
  discard: typeof discard;
  hasUnconsumed: typeof hasUnconsumed;
  current: typeof current;
} = {
  fresh,
  sourceOf,
  wrote,
  edge,
  sent,
  opened,
  ended,
  settled,
  interrupted,
  discard,
  hasUnconsumed,
  current,
};
