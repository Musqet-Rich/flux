import type { ContextLevel, FluxEvent } from '@flux/protocol';
import { existsSync } from 'node:fs';

import { contextLevel } from './context-level.ts';
import type { ContextTracker } from './create-context-tracker.ts';
import type { HeldStore, HeldWrite } from './create-held-store.ts';
import type { DropDeps } from './drop-held-writes.ts';
import type { SessionRecord } from './create-session-store.ts';
import type { NotesStamp } from './notes-file.ts';
import type {
  AttachedRecord,
  Mapped,
  SendFrom,
  SequenceTool,
  StepRef,
} from './supervisor-types.ts';

// A nudge sequence's state and its smallest moves (create-context-sequence.ts): what it runs on,
// the step it is on, and the timers that bound each step.

export interface SequenceHost {
  session: string;
  worktree: string;
  record: () => SessionRecord;
  held: HeldStore;
  tracker: ContextTracker;
  lastSeq: () => number;
  logUser: (text: string) => FluxEvent;
  // Sends a turn's input; `startsTurn` when nothing is running, so the turn is this send's. False
  // when the session closed while the input was prepared, so nothing was sent. `senders` is every
  // sender a held batch carries, for the turn's provenance (ADR 0042 § 4).
  deliver: (
    prompt: string,
    files: AttachedRecord[],
    from: SendFrom,
    startsTurn: boolean,
    senders?: SendFrom[],
    seqs?: number[],
  ) => Promise<boolean>;
  // Counts the supervisor's closes, so a step that awaited can tell the session closed meanwhile.
  closes: () => number;
  // Kills the agent: a step ran past its limit. `since`: the log's last seq when the limit was
  // armed, so only a turn still open since then is taken for the step's (the router's `limited`).
  interrupt: (since: number) => void;
  // Whether a turn has started since the last turn ended, and reporting the session idle, for a
  // held command that started none.
  started: () => boolean;
  idle: () => void;
  // Runs work on the supervisor's line queue, so a timer never interleaves with a line.
  serial: (work: () => Promise<void>) => void;
  // What dropping the held writes needs, at an interrupt (drop-held-writes.ts).
  drops: DropDeps;
}

export interface SequenceLimits {
  stepMs: number;
  commandMs: number;
  // Whether a running turn is warned (ADR 0063 § 6.2). The daemon's own limits set it; tests of
  // the held-write path leave it out, so their turns end over the threshold unwarned.
  warns?: boolean;
}

export interface TurnEnd {
  fromSend: boolean;
  unconsumed: boolean;
  errored: boolean;
  // The turn's provenance was `{self}` alone: it never makes a manager's compaction due (§ 12).
  self?: boolean;
  // The turn's sources (turn-provenance.ts), for the resume turn after a warned compaction.
  sources?: readonly string[];
}

export type Admission = 'pass' | 'hold' | 'start';

export interface ContextSequence {
  admit: (text: string, from: SendFrom, startsTurn: boolean) => Admission;
  hold: (write: HeldWrite, start: boolean) => Promise<void>;
  line: (mapped: Mapped) => void;
  inSequence: () => boolean;
  // A sequence is under way, from its start until its held writes have gone.
  active: () => boolean;
  seen: (level: ContextLevel) => void;
  turnEnded: (end: TurnEnd) => Promise<boolean>;
  // `unstarted`: the process never started, so nothing it was sent reached an agent.
  exited: (cause: 'close' | 'interrupt' | 'unstarted' | 'other') => Promise<boolean>;
  refusal: (tool: SequenceTool) => string | null;
  // A main-agent reading was taken: the running turn may be due its warning (ADR 0063 § 6.2).
  reading: () => Promise<void>;
  // The compaction guard is checking a tool call the running turn is about to make (ADR 0063 §
  // 6.5): the calls since the warning, this one counted (null when none is pending), and whether
  // the context is over the deny threshold. A `chain` manager, and a box with warnings off, are
  // never guarded.
  toolCalled: () => { sinceWarning: number | null; overDeny: boolean };
  // Whether a manager's `/compact` can run now: no sequence under way, and a session that can run
  // one (Claude, not archived, its worktree there).
  managerReady: () => boolean;
  // A manager's `/compact`, its row logged at `sent.seq`, run as a compaction step on its own; false when
  // nothing could be sent.
  managerCompact: (sent: ManagerSent) => Promise<boolean>;
  holds: (seq: number) => boolean;
  holdsOperator: () => boolean;
  resume: () => Promise<void>;
  // The step the session is on, for a manager's read (ADR 0046); null between steps.
  step: () => StepRef | null;
}

// A manager's `/compact`: its text, its logged row and the manager that sent it.
export interface ManagerSent {
  text: string;
  seq: number;
  manager: string;
}

export interface Run {
  phase: 'nudge' | 'compact' | 'deliver' | 'batch';
  seen: ContextLevel;
  landed: boolean;
  notes: NotesStamp | null;
  // The running turn was warned (ADR 0063 § 6.2), so its notes are written and no notes turn runs.
  warned: boolean;
  // Where the current step's skipped range starts (0 when none is open), and its own `msg.user`.
  from: number;
  step: number;
  // Writes held during the open step range, whose rows stay readable.
  exclude: number[];
  // Held writes sent but not yet shown taken (no line from the agent since), still held so an
  // agent that never started can drop them; and whether the nudge waits for a turn already running.
  inFlight: number[];
  waitTurn: boolean;
  // Started by a turn's end, so a successful compaction with nothing held sends a resume turn
  // (#135), for the senders the warned turn was for (ADR 0063 § 6.4), or the daemon's own if none.
  resume: boolean;
  senders: SendFrom[] | null;
  // A manager's `/compact` (ADR 0042 § 20): a compaction step on its own, with no nudge before it, whose end raises no level and pushes nothing, since the manager
  // sent it and reads the outcome. Null for a nudge sequence.
  managerSent: ManagerSent | null;
  // A `chain` manager's auto-compact (ADR 0042 § 12): the compaction step alone, with no notes
  // turn, its end feeding the manager's trigger.
  auto: boolean;
  compacting: boolean;
  reading: boolean;
  limit: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  // Bumped whenever the timer is cleared, so a timer that fired just before is ignored.
  gen: number;
}

export interface Warned {
  notes: NotesStamp | null;
  sources: (readonly string[])[];
  carried: boolean;
  // Tool calls the compaction guard has checked since the warning went (ADR 0063 § 6.5).
  calls: number;
}

export interface Seq {
  host: SequenceHost;
  limits: SequenceLimits;
  run: Run | null;
  // The compaction warning sent into a running turn (ADR 0063 § 6.2), with the notes file as it
  // stood then; null until one is sent, and again once a sequence takes it or the process goes.
  // `sources` holds each turn it has seen end (the warned turn's, then the one it waited for);
  // `carried` once it has waited past a turn's end, after which the next end drops it.
  warned: Warned | null;
}

const freshRun = (phase: Run['phase'], seen: ContextLevel): Run => ({
  phase,
  seen,
  landed: false,
  notes: null,
  warned: false,
  from: 0,
  step: 0,
  exclude: [],
  inFlight: [],
  waitTurn: false,
  resume: false,
  senders: null,
  managerSent: null,
  auto: false,
  compacting: false,
  reading: false,
  limit: false,
  timer: null,
  gen: 0,
});

const levelNow = (s: Seq): ContextLevel => {
  const level = s.host.record().contextLevel;
  return contextLevel.isLevel(level) ? level : 'ok';
};

const eligible = (s: Seq): boolean => {
  const record = s.host.record();
  return record.harness === 'claude' && !record.archived && existsSync(s.host.worktree);
};

// A `chain` manager, with the chain gate open, is never nudged: its auto-compact (ADR 0042 § 12)
// runs instead.
const managed = (s: Seq): boolean => s.host.tracker.auto?.chain(s.host.session) === true;

const clear = (run: Run): void => {
  if (run.timer !== null) clearTimeout(run.timer);
  run.timer = null;
  run.gen += 1;
};

// A timer for this step only: by the time its work reaches the line queue the step may have
// moved on, and then it does nothing.
const arm = (s: Seq, run: Run, ms: number, fire: () => Promise<void>): void => {
  clear(run);
  const gen = run.gen;
  run.timer = setTimeout(() => {
    run.timer = null;
    s.host.serial(() => (s.run === run && run.gen === gen ? fire() : Promise.resolve()));
  }, ms);
  run.timer.unref();
};

// A step past its limit: the agent is killed, and its exit carries the sequence on.
const armStep = (s: Seq, run: Run): void => {
  const since = s.host.lastSeq();
  arm(s, run, s.limits.stepMs, () => {
    run.limit = true;
    s.host.interrupt(since);
    return Promise.resolve();
  });
};

// A manager's `/compact` persists as delivering: after a self-update its held writes go out
// directly, never behind a nudge nobody asked for.
const persist = (s: Seq, run: Run): void => {
  const phase = run.phase === 'batch' || run.managerSent !== null ? 'deliver' : run.phase;
  s.host.held.setSequence(s.host.session, { phase, landed: run.landed });
};

const finish = (s: Seq, run: Run): void => {
  clear(run);
  s.host.held.setSequence(s.host.session, null);
  s.run = null;
};

// The step's own rows so far, up to `to`, are skipped by `flux_read` (ADR 0042 § 20). A
// step's range starts at its own `msg.user`; a write held during it is cut out, and a turn the
// harness started inside it is left out (create-context-sequence.ts `waitOn`), so those stay
// readable.
const skipTo = (s: Seq, run: Run, to: number): void => {
  let from = run.from;
  const cuts = [...run.exclude.filter((seq) => seq >= from && seq <= to), to + 1];
  for (const cut of from > 0 ? cuts.toSorted((a, b) => a - b) : []) {
    if (cut > from) s.host.held.addSkip(s.host.session, from, cut - 1);
    from = cut + 1;
  }
  run.from = 0;
  run.exclude = [];
};

// The session closed under a step (an archive or restart, while it awaited or ran): the run stops
// here, its rows so far are skipped, and what is persisted is left to whoever closed it.
const abandon = (s: Seq, run: Run): void => {
  clear(run);
  skipTo(s, run, s.host.lastSeq());
  if (s.run === run) s.run = null;
};

// The held writes not yet sent.
const waiting = (s: Seq, run: Run | null): HeldWrite[] =>
  s.host.held.held(s.host.session).filter((w) => !(run?.inFlight.includes(w.seq) ?? false));

// What was sent reached the agent (a line came, or a command's time ran out): no longer held.
const taken = (s: Seq, run: Run): void => {
  for (const seq of run.inFlight) s.host.held.unhold(s.host.session, seq);
  run.inFlight = [];
};

const defaultLimits: SequenceLimits = { stepMs: 10 * 60_000, commandMs: 30_000, warns: true };

export const sequenceRun: {
  defaultLimits: SequenceLimits;
  fresh: typeof freshRun;
  levelNow: typeof levelNow;
  eligible: typeof eligible;
  managed: typeof managed;
  clear: typeof clear;
  arm: typeof arm;
  armStep: typeof armStep;
  persist: typeof persist;
  finish: typeof finish;
  abandon: typeof abandon;
  skipTo: typeof skipTo;
  waiting: typeof waiting;
  taken: typeof taken;
} = {
  defaultLimits,
  fresh: freshRun,
  levelNow,
  eligible,
  managed,
  clear,
  arm,
  armStep,
  persist,
  finish,
  abandon,
  skipTo,
  waiting,
  taken,
};
