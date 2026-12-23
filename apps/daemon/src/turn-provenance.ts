import type { InFlight, SendFrom, WriteRef } from './supervisor-types.ts';

// Turn provenance (ADR 0042 § 4): who each turn is for. Every write is tagged with its sources,
// `operator`, `manager:<session>`, `wake`, `pr` (a subscribed PR's change, ADR 0063 § 7), `script`
// (a local script's `flux send`, ADR 0059), `update` (a self-update's message to a child that
// resumes itself, whose turn is reported like any other, ADR 0048 § 6) or `self` (the daemon's
// other sends), and a turn's provenance is the set of sources of the writes it takes, logged on
// its `turn.started`.
//
// A write that starts a turn gives it its sources. On a harness that folds a write sent while a
// turn runs into that turn (Claude, fixtures/claude/README-routing.md; pi, whose `followUp` run
// goes on inside the Flux turn that ends at `agent_settled`), the write joins it; on one that runs
// it as a turn of its own after (opencode's queued run), it waits for that turn. A turn takes
// its writes once, at its edge (`idle` or `ended` to `running`) or at its first line, whichever
// comes first: the oldest write waiting is its own, and on a folding harness the sources of every
// other one waiting are added too (the safe direction), those staying for the turns after; on
// opencode a waiting write's sources are its own turn's only.
//
// Each turn logs one `turn.started`: at its edge, or, for a turn the daemon starts while the
// session already shows running, as it is sent (`sent`).
//
// A write is consumed once a turn took it as its own or, folded into a running turn, once that
// turn ends with nothing left pending in the binder (supervisor-turns.ts), or with its own echo
// read inside the turn (`echoed`, the binder's proof it was folded in); otherwise it waits, as
// Claude may yet run it as a turn of its own, until a turn takes it or the binder's settle window
// forgets it. A process exit, a close or an operator interrupt discards whatever is
// left, since no process remains to take it.

// `folded`: started a turn or joined the running one; `next`: waits for a turn of its own.
// `seqs`: its `msg.user` rows, when the send path passed them; `id`: the binder's id for it
// (supervisor-turns.ts `markWrite`), to mark it when its echo is read; `echoed`: its echo was read
// inside the running turn, so that turn consumes it.
interface PendingWrite {
  sources: string[];
  kind: 'folded' | 'next';
  seqs: number[];
  id?: number;
  echoed?: true;
}

export interface Provenance {
  // Whether the harness folds a write sent mid-turn into the running turn.
  folds: boolean;
  // The running (or starting) turn's sources; empty between turns.
  turn: Set<string>;
  // Whether that turn has taken its writes yet: from then until it ends, a turn is running here,
  // whatever state the session still shows (a turn's end is read before its idle is set).
  taken: boolean;
  // Whether its `turn.started` is logged.
  logged: boolean;
  // Writes no turn has consumed yet, oldest first.
  unconsumed: PendingWrite[];
  // The writes the turn took as its own, for its `turn.started` and a manager's read.
  own: WriteRef[];
  // The operator interrupted the turn (ADR 0049: its end is no reply).
  stopped: boolean;
}

interface ProvenanceState {
  provenance: Provenance;
}

const fresh = (folds: boolean): Provenance => ({
  folds,
  turn: new Set(),
  taken: false,
  logged: false,
  unconsumed: [],
  own: [],
  stopped: false,
});

// A turn ends, or a write starts the next: nothing is taken or logged for it yet.
const unlogged = (p: Provenance): void => {
  p.taken = false;
  p.logged = false;
  p.own = [];
  p.stopped = false;
};

const sourceOf = (from: SendFrom): string => {
  if (typeof from === 'object') return `manager:${from.manager}`;
  return from === 'other' ? 'self' : from;
};

const listed = (turn: Set<string>): string[] => [...turn].toSorted();

// Each of a write's rows with its sender. A held batch has one sender per row; a write that wake
// entries rode along with has its wake source first, with no row of its own, so rows pair with
// the sources from the end.
const paired = (write: PendingWrite): WriteRef[] => {
  const skip = write.sources.length - write.seqs.length;
  return write.seqs.map((seq, i) => ({ seq, source: write.sources[skip + i] ?? 'self' }));
};

// A write delivered to the agent, with every sender it carries (a held batch has several);
// `starts` when it starts a turn of its own (supervisor-turns.ts).
const wrote = (
  ctx: ProvenanceState,
  froms: SendFrom[],
  starts: boolean,
  seqs: number[] = [],
  id?: number,
): void => {
  const p = ctx.provenance;
  const sources = froms.map((from) => sourceOf(from));
  const ref = id === undefined ? {} : { id };
  if (starts) {
    // The binder forgets what was pending (supervisor-turns.ts `markWrite`), and so does this.
    p.turn = new Set(sources);
    unlogged(p);
    const own: PendingWrite = { sources, kind: 'folded', seqs, ...ref };
    p.unconsumed = [own];
    return;
  }
  // The daemon's own write joins no running turn (a compaction warning folded in, ADR 0063 §
  // 6.2): it makes no turn the box's, so a turn with no sender still reports. Run as a turn of its
  // own, that turn is `{self}`.
  const joins = p.folds && p.taken;
  const joining = joins ? sources.filter((source) => source !== 'self') : [];
  for (const source of joining) p.turn.add(source);
  p.unconsumed.push({ sources, kind: joins ? 'folded' : 'next', seqs, ...ref });
};

// The binder read a pending write's echo inside the running turn (supervisor-turns.ts `echoed`):
// that write was folded into the turn, which consumes it at its end whatever else is pending.
// Marked by the binder's id, so it is the very write the binder matched; one already taken or
// discarded is simply not found.
const echoed = (ctx: ProvenanceState, id: number): void => {
  const write = ctx.provenance.unconsumed.find((w) => w.id === id);
  if (write !== undefined) write.echoed = true;
};

// The turn takes its writes: its own (the folded ones and the oldest waiting) are consumed, the
// others waiting stay, adding their sources only on a folding harness.
const take = (p: Provenance): void => {
  p.taken = true;
  const kept: PendingWrite[] = [];
  let own = true;
  for (const write of p.unconsumed) {
    const waits = write.kind === 'next' && !own;
    // On a harness that runs each queued write as its own turn, a waiting write's sources are its
    // own turn's, not this one's.
    // The daemon's own write waiting behind the turn makes it no more the box's (`wrote`).
    const adds = waits ? write.sources.filter((source) => source !== 'self') : write.sources;
    for (const source of waits && !p.folds ? [] : adds) p.turn.add(source);
    if (waits) kept.push(write);
    else p.own.push(...paired(write));
    if (write.kind === 'next') own = false;
  }
  p.unconsumed = kept;
};

// The turn is logged with what it has taken.
const logged = (p: Provenance): string[] => {
  p.logged = true;
  return listed(p.turn);
};

// A turn the daemon starts while the session is already reported running (a nudge sequence's
// step or held batch), so with no edge: it takes its writes and is logged as it is sent.
const sent = (ctx: ProvenanceState): string[] => {
  take(ctx.provenance);
  return logged(ctx.provenance);
};

// A turn edge. Returns what the turn's `turn.started` carries, or null when its first line came
// first and logged it already.
const edge = (ctx: ProvenanceState): string[] | null => {
  const p = ctx.provenance;
  if (p.logged) return null;
  if (!p.taken) take(p);
  return logged(p);
};

// A turn's first line: the turn takes its writes if nothing has yet; its edge logs it.
const opened = (ctx: ProvenanceState): void => {
  if (!ctx.provenance.taken) take(ctx.provenance);
};

// A `turn.ended`. `pending` when the binder still has a write waiting behind the turn: the writes
// folded into it then wait too, since the harness may run one as a turn of its own, all but those
// whose echo the turn read, which it consumes.
const ended = (ctx: ProvenanceState, pending: boolean): void => {
  const p = ctx.provenance;
  p.turn = new Set();
  unlogged(p);
  const kept = p.unconsumed.filter((w) => w.echoed !== true);
  p.unconsumed = pending
    ? kept.map((w) => (w.kind === 'folded' ? { ...w, kind: 'next' } : w))
    : kept.filter((w) => w.kind !== 'folded');
};

// The binder's settle window ran out with no turn: whatever was waiting was folded in or will
// start nothing.
const settled = (ctx: ProvenanceState): void => {
  ctx.provenance.unconsumed = [];
};

// The operator stopped the turn: it counts as theirs, and nothing sent is taken now.
const interrupted = (ctx: ProvenanceState): void => {
  if (ctx.provenance.taken) {
    ctx.provenance.turn.add('operator');
    ctx.provenance.stopped = true;
  }
  ctx.provenance.unconsumed = [];
};

// The process is gone (an exit or a close): nothing is pending and no turn runs.
const discard = (ctx: ProvenanceState): void => {
  ctx.provenance = fresh(ctx.provenance.folds);
};

const hasUnconsumed = (ctx: ProvenanceState): boolean => ctx.provenance.unconsumed.length > 0;

const current = (ctx: ProvenanceState): string[] => listed(ctx.provenance.turn);

// The turn is the daemon's own alone (`{self}`), as a compaction's turn is.
const selfOnly = (ctx: ProvenanceState): boolean => {
  const turn = current(ctx);
  return turn.length > 0 && turn.every((source) => source === 'self');
};

// Whether the operator interrupted the running turn.
const stopped = (ctx: ProvenanceState): boolean => ctx.provenance.stopped;

// The seqs of the writes the logged turn took as its own.
const own = (ctx: ProvenanceState): number[] => ctx.provenance.own.map((w) => w.seq);

// What the session is on and what waits behind it, for a manager's read (ADR 0046). A write folded
// into a turn that has not taken its writes yet is still waiting for it.
const inFlight = (ctx: ProvenanceState): InFlight => {
  const p = ctx.provenance;
  const pending = p.unconsumed;
  const folded = p.taken ? pending.filter((w) => w.kind === 'folded') : [];
  const queued = pending.filter((w) => !folded.includes(w));
  return {
    turn: [...(p.taken ? p.own : []), ...folded.flatMap((w) => paired(w))],
    queued: queued.flatMap((w) => paired(w)),
  };
};

export const turnProvenance: {
  fresh: typeof fresh;
  sourceOf: typeof sourceOf;
  wrote: typeof wrote;
  echoed: typeof echoed;
  edge: typeof edge;
  sent: typeof sent;
  opened: typeof opened;
  ended: typeof ended;
  settled: typeof settled;
  interrupted: typeof interrupted;
  discard: typeof discard;
  hasUnconsumed: typeof hasUnconsumed;
  current: typeof current;
  selfOnly: typeof selfOnly;
  own: typeof own;
  inFlight: typeof inFlight;
  stopped: typeof stopped;
} = {
  fresh,
  sourceOf,
  wrote,
  echoed,
  edge,
  sent,
  opened,
  ended,
  settled,
  interrupted,
  discard,
  hasUnconsumed,
  current,
  selfOnly,
  own,
  inFlight,
  stopped,
};
