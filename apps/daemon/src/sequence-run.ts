import type { ContextLevel, FluxEvent } from '@flux/protocol';
import { existsSync } from 'node:fs';

import { contextLevel } from './context-level.ts';
import type { ContextTracker } from './create-context-tracker.ts';
import type { HeldStore, HeldWrite } from './create-held-store.ts';
import type { DropDeps } from './drop-held-writes.ts';
import type { SessionRecord } from './create-session-store.ts';
import type { NotesStamp } from './notes-file.ts';
import type { AttachedRecord, Mapped, SendFrom, SequenceTool } from './supervisor-types.ts';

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
  // Sends a turn's input; `startsTurn` when nothing is running, so the turn is this send's.
  deliver: (
    prompt: string,
    files: AttachedRecord[],
    from: SendFrom,
    startsTurn: boolean,
  ) => Promise<void>;
  // Kills the agent: a step ran past its limit.
  interrupt: () => void;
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
}

export interface TurnEnd {
  fromSend: boolean;
  unconsumed: boolean;
  errored: boolean;
}

export type Admission = 'pass' | 'hold' | 'start';

export interface ContextSequence {
  admit: (text: string, from: SendFrom, startsTurn: boolean) => Admission;
  hold: (write: HeldWrite, start: boolean) => Promise<void>;
  line: (mapped: Mapped) => void;
  inSequence: () => boolean;
  seen: (level: ContextLevel) => void;
  turnEnded: (end: TurnEnd) => Promise<boolean>;
  exited: (cause: 'close' | 'interrupt' | 'other') => Promise<boolean>;
  refusal: (tool: SequenceTool) => string | null;
  compact: (focus?: string) => boolean;
  holds: (seq: number) => boolean;
  holdsOperator: () => boolean;
  resume: () => Promise<void>;
}

export interface Run {
  phase: 'nudge' | 'compact' | 'deliver' | 'batch';
  seen: ContextLevel;
  landed: boolean;
  focus: string | null;
  focusRecorded: boolean;
  notes: NotesStamp | null;
  from: number;
  compacting: boolean;
  reading: boolean;
  limit: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface Seq {
  host: SequenceHost;
  limits: SequenceLimits;
  run: Run | null;
}

const freshRun = (phase: Run['phase'], seen: ContextLevel): Run => ({
  phase,
  seen,
  landed: false,
  focus: null,
  focusRecorded: false,
  notes: null,
  from: 0,
  compacting: false,
  reading: false,
  limit: false,
  timer: null,
});

const levelNow = (s: Seq): ContextLevel => {
  const level = s.host.record().contextLevel;
  return contextLevel.isLevel(level) ? level : 'ok';
};

const eligible = (s: Seq): boolean => {
  const record = s.host.record();
  return record.harness === 'claude' && !record.archived && existsSync(s.host.worktree);
};

const clear = (run: Run): void => {
  if (run.timer !== null) clearTimeout(run.timer);
  run.timer = null;
};

const arm = (s: Seq, run: Run, ms: number, fire: () => Promise<void>): void => {
  clear(run);
  run.timer = setTimeout(() => {
    run.timer = null;
    s.host.serial(fire);
  }, ms);
  run.timer.unref();
};

// A step past its limit: the agent is killed, and its exit carries the sequence on.
const armStep = (s: Seq, run: Run): void => {
  arm(s, run, s.limits.stepMs, () => {
    run.limit = true;
    s.host.interrupt();
    return Promise.resolve();
  });
};

const persist = (s: Seq, run: Run): void => {
  const phase = run.phase === 'batch' ? 'deliver' : run.phase;
  s.host.held.setSequence(s.host.session, { phase, landed: run.landed });
};

const finish = (s: Seq, run: Run): void => {
  clear(run);
  s.host.held.setSequence(s.host.session, null);
  s.run = null;
};

const defaultLimits: SequenceLimits = { stepMs: 10 * 60_000, commandMs: 30_000 };

export const sequenceRun: {
  defaultLimits: SequenceLimits;
  fresh: typeof freshRun;
  levelNow: typeof levelNow;
  eligible: typeof eligible;
  clear: typeof clear;
  arm: typeof arm;
  armStep: typeof armStep;
  persist: typeof persist;
  finish: typeof finish;
} = { defaultLimits, fresh: freshRun, levelNow, eligible, clear, arm, armStep, persist, finish };
