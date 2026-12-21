import { contextLevel } from './context-level.ts';
import { dropHeldWrites } from './drop-held-writes.ts';
import { notesFile } from './notes-file.ts';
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

// The daemon's compaction (ADR 0063 § 6), one sequence per supervisor; no agent tool compacts.
// Once a Claude session's level rises above `nudged` while a turn runs, the daemon sends one
// warning into that turn: save the notes to `.flux/state.md`, then finish (and, managed, report) as
// usual. When a turn ends over the threshold the daemon sends `/compact` itself, and when the
// compaction ends the held writes go out (any held slash command alone first, then the rest as one
// turn), or, with nothing held, a `self` resume turn. A compaction due with no warning sent (a
// write that would start the next turn while the level is above `nudged`, which is then held, or
// a turn that ended before a warning could go) runs a notes turn of the daemon's own first. The
// session is reported `running` from the start to the end of the last turn the daemon sends, so
// there is one idle, with its push and ring; a warning that missed its turn leaves one more, at
// that turn's end, before the warning's own turn runs. A manager's `/compact` runs as the compaction step
// alone (`managerCompact`), with no nudge before it and nothing written or pushed at its end. A
// `chain` manager is never nudged: its due auto-compact (ADR 0042 § 12) runs as that step alone.

const { afterNudge, begin, deliverNext, dropInFlight, endCompaction, sendNudge } = sequenceSteps;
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

// How a compaction step ended: landed, else errored (an API error, a usage limit) or failed.
const outcomeOf = (run: Run, errored: boolean): 'succeeded' | 'errored' | 'failed' => {
  if (run.landed) return 'succeeded';
  return errored ? 'errored' : 'failed';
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
    return endCompaction(s, run, outcomeOf(run, end.errored));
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

// A warned turn, or one the session started itself, ending over a threshold with nothing pending
// behind it runs the sequence at once, so the compaction follows the turn's report (ADR 0063 §
// 6.3); a warning still waiting for its own turn is that turn's to act on first. An unwarned turn
// a write started leaves the compaction to the next turn-starting write, as before.
const selfStart = async (s: Seq, end: TurnEnd): Promise<boolean> => {
  if (managed(s)) return autoStart(s, end);
  const warned = s.warned;
  if (end.fromSend && warned === null) return false;
  if (warned !== null && end.sources !== undefined) warned.sources.push(end.sources);
  if (!s.host.tracker.nudgeDue(s.host.session)) {
    s.warned = null;
    return false;
  }
  if (!end.unconsumed && eligible(s) && heldNow(s) === 0)
    return begin(s, true, warned === null ? end.sources : undefined);
  carry(s);
  return false;
};

// A warning not acted on at its turn's end waits for one more turn (the warning's own, when it
// came after the turn's last call), then goes: a later turn over the threshold is warned afresh.
// The turn it waits for starts a fresh grace, so a turn the operator's write started is not
// refused from its first call.
const carry = (s: Seq): void => {
  if (s.warned === null) return;
  if (s.warned.carried) s.warned = null;
  else {
    s.warned.carried = true;
    s.warned.calls = 0;
  }
};

// A reading in a running turn that leaves the level above `nudged` sends the warning into that turn
// (ADR 0063 § 6.2), once: not inside a sequence, not to a `chain` manager (its auto-compact runs
// instead, § 12 of ADR 0042), and not to a session with no tool that writes a file. The notes file
// is stamped first, so the compaction can tell whether the turn wrote it.
const warn = async (s: Seq): Promise<void> => {
  const { host } = s;
  if (s.limits.warns !== true || s.run !== null || s.warned !== null) return;
  if (!host.started() || managed(s) || !eligible(s)) return;
  const record = host.record();
  if (notesFile.readOnly(record.tools) || !host.tracker.nudgeDue(host.session)) return;
  const closes = host.closes();
  await notesFile.exclude(host.worktree);
  const notes = await notesFile.stamp(host.worktree);
  if (host.closes() !== closes || s.run !== null || !host.started()) return;
  const text = nudgeTexts.warning(record.contextTokens ?? 0);
  const row = host.logUser(text);
  host.held.addSkip(host.session, row.seq, row.seq);
  // Folded into the running turn it leaves that turn's sources as they were; run as a turn of its
  // own it is the daemon's (turn-provenance.ts).
  if (await host.deliver(text, [], 'other', false)) {
    s.warned = { notes, sources: [], carried: false, calls: 0 };
  }
};

// One tool call the compaction guard checks (ADR 0063 § 6.5), counted against the warning. The
// guard acts only while a warning is pending, whose turn's end starts the compaction: over the
// deny mark with none (a compaction that failed, an interrupted one, a nudge skipped) nothing
// would compact, and a turn denied every tool would stay so.
const toolCalled = (s: Seq): { sinceWarning: number | null; overDeny: boolean } => {
  if (s.limits.warns !== true || managed(s) || s.warned === null) {
    return { sinceWarning: null, overDeny: false };
  }
  s.warned.calls += 1;
  return { sinceWarning: s.warned.calls, overDeny: s.host.tracker.overDeny(s.host.session) };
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
  s.warned = null;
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
    return endCompaction(s, run, outcomeOf(run, false));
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
  const s: Seq = { host, limits, run: null, warned: null };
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
    reading: () => warn(s),
    toolCalled: () => toolCalled(s),
    managerReady: () => s.run === null && eligible(s),
    managerCompact: (sent) => sequenceSteps.managerCompact(s, sent),
    holds: (seq) => host.held.held(host.session).some((w) => w.seq === seq),
    holdsOperator: () => host.held.held(host.session).some((w) => w.sender.kind === 'operator'),
    resume: () => resume(s),
    step: () => onStep(s.run),
  };
};
