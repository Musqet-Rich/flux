import { contextLevel } from './context-level.ts';
import { dropHeldWrites } from './drop-held-writes.ts';
import { nudgeTexts } from './nudge-texts.ts';
import type {
  Admission,
  ContextSequence,
  Run,
  Seq,
  SequenceHost,
  SequenceLimits,
  TurnEnd,
} from './sequence-run.ts';
import { sequenceRun } from './sequence-run.ts';
import { sequenceSteps } from './sequence-steps.ts';
import type { Mapped, SendFrom, SequenceTool, StepRef } from './supervisor-types.ts';

export type { ContextSequence, ManagerSent, SequenceHost, SequenceLimits } from './sequence-run.ts';

// The nudge before the next write (ADR 0042 § 20), one per supervisor. When a write would start a
// Claude session's next turn while its level is above `nudged`, the write is held and the session
// is sent one message asking it to save its notes to `.flux/state.md` and compact; when that turn
// ends the daemon sends `/compact` itself, and when the compaction ends the held writes go out
// (any held slash command alone first, then the rest as one turn). A turn the session started
// itself that ends over a threshold runs the same sequence at once, with nothing held. The
// session is reported `running` from the start to the end of the last turn the daemon sends, so
// there is one idle, with its push and ring. A manager's `/compact` runs as the compaction step
// alone (`managerCompact`), with no nudge before it and nothing written or pushed at its end. A
// `chain` manager is never nudged: its due auto-compact (ADR 0042 § 12) runs as that step alone.

const { afterNudge, begin, causes, deliverNext, dropInFlight, endCompaction, sendNudge } =
  sequenceSteps;
const { abandon, clear, eligible, finish, levelNow, managed, persist, skipTo, taken, waiting } =
  sequenceRun;

// The compaction step waits past a turn the harness started: of the rows so far only the
// `/compact` row itself is skipped, and the step's range starts again after them, judged afresh.
const waitOn = (s: Seq, run: Run): void => {
  skipTo(s, run, run.from === run.step ? run.step : 0);
  run.from = s.host.lastSeq() + 1;
  run.reading = false;
  run.compacting = false;
};

// A write held during a step's turn stays readable: its row is cut out of the step's range.
const cutAround = (s: Seq, seq: number): void => {
  if (s.run !== null && s.run.from > 0) s.run.exclude.push(seq);
};

const heldNow = (s: Seq): number => waiting(s, s.run).length;

// The sequence has started but not yet sent its nudge (the notes file being prepared, or a
// harness turn running first).
const preparing = (run: Run): boolean => run.phase === 'nudge' && run.step === 0 && !run.waitTurn;

const crashCause = (run: Run, cause: string): string => {
  if (run.limit) return causes.limit;
  return cause === 'unstarted' ? causes.unstarted : causes.crash;
};

// Only a turn's own lines show the agent took what it was sent, never a background task's notice
// or a rate-limit line.
const turnLine = (m: Mapped): boolean =>
  m.turnStart === true ||
  m.running === true ||
  m.compacting === true ||
  m.context !== undefined ||
  m.turnEnded === true ||
  m.events.some((e) => e.type === 'msg.assistant' || e.type === 'tool.start');

const turnEnded = async (s: Seq, run: Run, end: TurnEnd): Promise<boolean> => {
  taken(s, run);
  // A turn that ends while the notes file is still being prepared is the harness's: `begin` sends
  // the nudge once it is ready, so nothing advances here.
  if (preparing(run)) return true;
  if (run.phase === 'nudge') {
    clear(run);
    // The turn the harness started before the nudge went has ended: the nudge goes now.
    return run.waitTurn ? sendNudge(s, run) : afterNudge(s, run);
  }
  if (run.phase === 'compact') {
    // A turn with a model call and no compaction lines is one the harness started ahead of it:
    // its rows stay readable, and the step waits on for the compaction's own turn.
    if (!run.compacting && run.reading) {
      waitOn(s, run);
      return true;
    }
    if (run.landed) return endCompaction(s, run, 'succeeded', '');
    return endCompaction(s, run, end.errored ? 'errored' : 'failed', causes.boundary);
  }
  // A write held while the batch was being sent goes after the batch's turn.
  if (run.phase === 'deliver' || heldNow(s) > 0) {
    return (await deliverNext(s, run)) || afterExchange(s, end);
  }
  finish(s, run);
  return afterExchange(s, end);
};

// A `chain` manager's turn that ends above its trigger makes its compaction due (ADR 0042 § 12);
// the daemon sends it at once while nothing waits behind the turn and the delivery check allows,
// and otherwise it runs before the manager's next turn-starting write. A `self` turn never does.
const autoStart = async (s: Seq, end: TurnEnd): Promise<boolean> => {
  const { session, tracker } = s.host;
  if (end.self === true || tracker.auto === undefined) return false;
  if (!tracker.auto.turnEnded(session) || end.unconsumed || !eligible(s)) return false;
  if (heldNow(s) > 0 || !tracker.auto.sendable(session)) return false;
  return begin(s);
};

// The exchange's last turn ended: a `chain` manager's trigger is checked as at any turn's end.
const afterExchange = (s: Seq, end: TurnEnd): Promise<boolean> =>
  s.run === null && managed(s) ? autoStart(s, end) : Promise.resolve(false);

// A turn the session started itself, ending over a threshold with nothing pending behind it,
// runs the sequence at once.
const selfStart = async (s: Seq, end: TurnEnd): Promise<boolean> => {
  if (managed(s)) return autoStart(s, end);
  if (end.fromSend || end.unconsumed || !eligible(s)) return false;
  if (!s.host.tracker.nudgeDue(s.host.session)) return false;
  if (heldNow(s) > 0) return false;
  return begin(s, true);
};

// The agent's process went. A close (restart, clear, archive, a daemon stop) leaves what is
// persisted to whoever closed it; an interrupt drops the held writes and skips the next nudge;
// anything else (a crash, or a step limit) carries the sequence on, so the held writes go out.
// Either way the rows of the step it was on are skipped first, never the drops logged after.
// Held writes sent to a process that went before taking them (one that never started included)
// are dropped, each sender told, never resent; writes not yet sent stay held and follow the crash
// path. A close keeps nothing it already sent: those writes are no longer held, so nothing resends
// or drops them later. While the notes file is still being prepared, `begin` sends the nudge to
// the next process.
const exited = async (
  s: Seq,
  cause: 'close' | 'interrupt' | 'unstarted' | 'other',
): Promise<boolean> => {
  const run = s.run;
  if (run === null) return false;
  clear(run);
  if (cause === 'close') {
    sequenceSteps.dropUnsent(s, run, 'closed');
    taken(s, run);
    abandon(s, run);
    return false;
  }
  if (cause === 'interrupt') {
    sequenceSteps.dropUnsent(s, run, 'interrupt');
    skipTo(s, run, s.host.lastSeq());
    // A manager's `/compact`, or a manager's auto-compact (§ 12, which stays due), skips the next
    // nudge only when the interrupt dropped a write.
    const dropping = s.host.held.held(s.host.session).length > 0;
    const own = run.managerSent === null && !run.auto;
    const skip = run.phase !== 'batch' && (own || dropping);
    if (skip) s.host.held.setSkipNudge(s.host.session, true);
    if (dropping) dropHeldWrites(s.host.drops, s.host.session, 'interrupt');
    finish(s, run);
    return false;
  }
  dropInFlight(s, run);
  if (preparing(run)) return true;
  if (run.phase === 'nudge' && run.waitTurn) return sendNudge(s, run);
  if (run.phase === 'nudge' && run.limit) return afterNudge(s, run);
  if (run.phase === 'nudge' || run.phase === 'compact') {
    if (run.landed) return endCompaction(s, run, 'succeeded', '');
    return endCompaction(s, run, 'failed', crashCause(run, cause));
  }
  if (run.phase === 'deliver' || heldNow(s) > 0) return deliverNext(s, run);
  finish(s, run);
  return false;
};

// Before the nudge goes (a harness turn running first), only the ask is refused, as in any
// harness-started turn inside the sequence.
const refusal = (run: Run | null, tool: SequenceTool): string | null => {
  if (run === null || run.phase === 'batch') return null;
  if (run.phase === 'nudge' && run.step !== 0) return nudgeTexts.notNow;
  return tool === 'ask' ? nudgeTexts.notNowAsk : null;
};

const admit = (s: Seq, text: string, from: SendFrom, startsTurn: boolean): Admission => {
  if (s.run !== null && s.run.phase !== 'batch') return 'hold';
  const { held, session, tracker } = s.host;
  const skip = from === 'operator' && held.skipNudge(session);
  if (skip) held.setSkipNudge(session, false);
  if (!startsTurn || skip || nudgeTexts.isSetting(text) || !eligible(s)) return 'pass';
  // A `chain` manager's due compaction runs before the write, sent at once (ADR 0042 § 12).
  if (managed(s)) return tracker.auto?.due(session) === true ? 'start' : 'pass';
  return tracker.nudgeDue(session) ? 'start' : 'pass';
};

// After a self-update: the held writes go out once settling is done, directly if the compaction
// had landed, or after the sequence runs again from the nudge.
const resume = async (s: Seq): Promise<void> => {
  const row = s.host.held.sequence(s.host.session);
  if (row === null && s.host.held.held(s.host.session).length === 0) return;
  // A `chain` manager whose compaction is no longer due gets its held writes directly.
  const undue = managed(s) && s.host.tracker.auto?.due(s.host.session) !== true;
  if (undue || (row !== null && (row.landed || row.phase === 'deliver'))) {
    const run = sequenceRun.fresh('deliver', levelNow(s));
    s.run = run;
    await deliverNext(s, run);
    return;
  }
  await begin(s);
};

// The step's turn runs once its row is sent and no harness turn is ahead of it. While one is (a
// manager's `/compact` waiting to go, or a compaction step sent behind a turn the harness started,
// before the compaction's own lines show), the step is named as queued behind that turn: one the
// harness started first moves the step's range past its rows (`waitOn`), so `from` leaves the
// step's row.
const onStep = (run: Run | null): StepRef | null => {
  if (run === null) return null;
  const sent = run.managerSent;
  if (run.waitTurn) {
    return sent === null
      ? null
      : { kind: 'compaction', seq: sent.seq, manager: sent.manager, queued: true };
  }
  if (run.step === 0) return null;
  if (run.phase === 'nudge') return run.from === run.step ? { kind: 'notes', seq: run.step } : null;
  if (run.phase !== 'compact' || run.from === 0) return null;
  // A manager's `/compact` after rows logged since it starts its range past them, so its own row
  // is the one the manager's send logged.
  const ref: StepRef =
    sent === null
      ? { kind: 'compaction', seq: run.step }
      : { kind: 'compaction', seq: sent.seq, manager: sent.manager };
  const behind = !run.compacting && (run.reading || run.from !== run.step);
  return behind ? { ...ref, queued: true } : ref;
};

const line = (run: Run | null, mapped: Mapped, landed: () => void): void => {
  if (run === null) return;
  if (mapped.compacting === true || mapped.compacted !== undefined) run.compacting = true;
  if (mapped.context !== undefined) run.reading = true;
  if (mapped.compacted !== undefined && (run.phase === 'nudge' || run.phase === 'compact')) {
    run.landed = true;
    landed();
  }
};

export const createContextSequence = (
  host: SequenceHost,
  limits: SequenceLimits = sequenceRun.defaultLimits,
): ContextSequence => {
  const s: Seq = { host, limits, run: null };
  const inSequence = (): boolean => s.run?.phase === 'nudge' || s.run?.phase === 'compact';
  return {
    admit: (text, from, startsTurn) => admit(s, text, from, startsTurn),
    hold: async (write, start) => {
      host.held.hold(host.session, write);
      cutAround(s, write.seq);
      if (start) await begin(s);
    },
    line: (mapped) => {
      if (s.run !== null && s.run.inFlight.length > 0 && turnLine(mapped)) taken(s, s.run);
      line(s.run, mapped, () => {
        if (s.run !== null) persist(s, s.run);
      });
    },
    inSequence,
    active: () => s.run !== null,
    seen: (level) => {
      if (s.run !== null && inSequence()) s.run.seen = contextLevel.max(s.run.seen, level);
    },
    turnEnded: (end) => (s.run === null ? selfStart(s, end) : turnEnded(s, s.run, end)),
    exited: (cause) => exited(s, cause),
    refusal: (tool) => refusal(s.run, tool),
    // Before the nudge goes, a harness turn's flux_compact records its focus without locking it,
    // so the notes turn's own call still counts; it never compacts by itself in the sequence.
    compact: (focus) => {
      if (!inSequence() || s.run === null) return false;
      if (!s.run.focusRecorded) s.run.focus = focus ?? null;
      if (s.run.phase !== 'nudge' || s.run.step !== 0) s.run.focusRecorded = true;
      return true;
    },
    managerReady: () => s.run === null && eligible(s),
    managerCompact: (sent) => sequenceSteps.managerCompact(s, sent),
    holds: (seq) => host.held.held(host.session).some((w) => w.seq === seq),
    holdsOperator: () => host.held.held(host.session).some((w) => w.sender.kind === 'operator'),
    resume: () => resume(s),
    step: () => onStep(s.run),
  };
};
