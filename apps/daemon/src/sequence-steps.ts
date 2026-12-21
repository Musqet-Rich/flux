import { contextLevel } from './context-level.ts';
import type { HeldWrite } from './create-held-store.ts';
import { dropHeldWrites } from './drop-held-writes.ts';
import type { Batch } from './held-batch.ts';
import { heldBatch } from './held-batch.ts';
import { notesFile } from './notes-file.ts';
import { nudgeTexts } from './nudge-texts.ts';
import type { ManagerSent, Run, Seq } from './sequence-run.ts';
import { sequenceRun } from './sequence-run.ts';
import type { SendFrom } from './supervisor-types.ts';

// A compaction sequence's steps (create-context-sequence.ts, ADR 0063 § 6): the notes turn when
// the running turn was not warned, the compaction the daemon sends itself, and the held writes or
// the resume turn after it.

const { abandon, arm, armStep, clear, finish, levelNow, persist, skipTo, taken, waiting } =
  sequenceRun;

// Nothing could be sent (the agent cannot be spawned): the sequence ends, and every held write is
// dropped as for any write that will never be delivered, so each sender is told and the operator
// is offered theirs back as a draft. The step's rows are skipped first, never the drops.
// Held writes sent to an agent that went before taking them: dropped, each sender told, never
// resent. Writes not yet sent stay held.
const dropInFlight = (s: Seq, run: Run): void => {
  if (run.inFlight.length === 0) return;
  dropHeldWrites(s.host.drops, s.host.session, 'delivery failed', run.inFlight);
  run.inFlight = [];
};

const undeliverable = (s: Seq, run: Run): false => {
  clear(run);
  run.inFlight = [];
  skipTo(s, run, s.host.lastSeq());
  dropHeldWrites(s.host.drops, s.host.session, 'delivery failed');
  finish(s, run);
  return false;
};

// One input sent; false when nothing went, the sequence then ended: the session closed while the
// input was prepared, or sending failed.
const sendOrEnd = async (s: Seq, run: Run, out: Batch, startsTurn: boolean): Promise<boolean> => {
  try {
    const { prompt, files, from, senders, seqs } = out;
    if (await s.host.deliver(prompt, files, from, startsTurn, senders, seqs)) return true;
  } catch {
    return undeliverable(s, run);
  }
  abandon(s, run);
  return false;
};

// A step's own message, logged (unless its sender's row is logged already: `logged`, where its
// skipped range starts) and sent; its limit starts once it is sent. The limit flag is the step's
// own, so a later crash is never taken for an earlier step's limit.
const sendStep = async (s: Seq, run: Run, text: string, logged?: number): Promise<boolean> => {
  run.limit = false;
  run.from = logged ?? s.host.logUser(text).seq;
  run.step = run.from;
  if (!(await sendOrEnd(s, run, { prompt: text, files: [], from: 'other' }, true))) return false;
  armStep(s, run);
  return true;
};

const sendCompact = (s: Seq, run: Run, focus: string): Promise<boolean> => {
  run.phase = 'compact';
  run.compacting = false;
  run.reading = false;
  persist(s, run);
  return sendStep(s, run, `/compact ${focus}`);
};

// A manager's `/compact` that waited and will now never go (an interrupt, a close, a send that
// failed): logged as a `write.dropped` naming its row, so the manager sees it never ran.
const dropUnsent = (s: Seq, run: Run, reason: string): void => {
  const sent = run.managerSent;
  if (sent === null || !run.waitTurn) return;
  run.waitTurn = false;
  const { log, emit } = s.host.drops;
  const payload = { seq: sent.seq, by: 'manager', manager: sent.manager, reason };
  emit?.(log.append(s.host.session, { type: 'write.dropped', payload }));
};

// A manager's `/compact` step goes out. Rows logged since its own (a harness-started turn it
// waited for) stay readable: its row is skipped alone and the step's range starts after them. A
// compaction seen while it waited is not its own.
const sendManagerCompact = async (s: Seq, run: Run, sent: ManagerSent): Promise<boolean> => {
  const waited = run.waitTurn;
  run.phase = 'compact';
  run.landed = false;
  run.compacting = false;
  run.reading = false;
  persist(s, run);
  const last = s.host.lastSeq();
  if (last !== sent.seq) s.host.held.addSkip(s.host.session, sent.seq, sent.seq);
  const from = last === sent.seq ? sent.seq : last + 1;
  run.waitTurn = false;
  if (await sendStep(s, run, sent.text, from)) return true;
  run.waitTurn = waited;
  dropUnsent(s, run, 'delivery failed');
  return false;
};

// A manager's `/compact` (ADR 0042 § 20), its row `seq` logged by the send: the compaction step
// alone, its turn `self`. While a turn the harness started runs, it waits for that turn's end,
// bounded like any step, as `begin` waits to send its nudge.
const managerCompact = (s: Seq, sent: ManagerSent): Promise<boolean> => {
  // A manager's `/compact` takes the place of a compaction a warning was waiting for.
  s.warned = null;
  const run = sequenceRun.fresh('nudge', levelNow(s));
  run.managerSent = sent;
  s.run = run;
  if (!s.host.started()) return sendManagerCompact(s, run, run.managerSent);
  run.waitTurn = true;
  persist(s, run);
  armStep(s, run);
  return Promise.resolve(true);
};

// The notes turn, or the compaction at once: for a turn already warned (its notes judged against
// the warning's stamp), and for a session with no tool that writes a file.
const sendNudge = (s: Seq, run: Run): Promise<boolean> => {
  if (run.managerSent !== null) return sendManagerCompact(s, run, run.managerSent);
  run.waitTurn = false;
  if (run.auto) return sendCompact(s, run, nudgeTexts.managerFocus);
  if (run.warned) return afterNudge(s, run);
  const record = s.host.record();
  if (notesFile.readOnly(record.tools)) return sendCompact(s, run, nudgeTexts.staleFocus);
  persist(s, run);
  return sendStep(s, run, nudgeTexts.nudge(record.contextTokens ?? 0));
};

// True while the sequence runs on. An archive or restart while git ran leaves no sequence row and
// spawns no agent for it; a turn the harness started meanwhile runs first, and the nudge goes as
// it ends, so that turn's end is never taken for the nudge's.
// A `chain` manager's due compaction (ADR 0042 § 12) begins the same way with no notes turn.
// `sources`: the ending turn's, when an unwarned turn's end sets the sequence off, so its resume
// turn is gated and routed as that turn was.
const begin = async (s: Seq, resume = false, sources?: readonly string[]): Promise<boolean> => {
  const run = sequenceRun.fresh('nudge', levelNow(s));
  run.auto = sequenceRun.managed(s);
  run.resume = resume && !run.auto;
  const warned = s.warned;
  s.warned = null;
  s.run = run;
  const closes = s.host.closes();
  if (!run.auto && warned !== null) {
    run.warned = true;
    run.notes = warned.notes;
    run.senders = resumeSenders(warned.sources);
  } else if (!run.auto) {
    if (run.resume && sources !== undefined) run.senders = resumeSenders([sources]);
    await notesFile.exclude(s.host.worktree);
    run.notes = await notesFile.stamp(s.host.worktree);
  }
  if (s.host.closes() !== closes || s.run !== run) {
    abandon(s, run);
    return false;
  }
  if (!s.host.started()) return sendNudge(s, run);
  run.waitTurn = true;
  persist(s, run);
  // The wait is bounded like any step: past the limit the agent is interrupted, and its exit
  // sends the nudge to the next process.
  armStep(s, run);
  return true;
};

// The notes turn ended (or ran past its limit), or a warned turn did: the compaction goes out
// whatever the turn did, told to read the notes only if they were written since.
const afterNudge = async (s: Seq, run: Run): Promise<boolean> => {
  skipTo(s, run, s.host.lastSeq());
  const after = await notesFile.stamp(s.host.worktree);
  const focus = notesFile.changed(run.notes, after)
    ? nudgeTexts.defaultFocus
    : nudgeTexts.staleFocus;
  return sendCompact(s, run, focus);
};

// Held writes sent as one input, each unheld once a line shows the agent took it. Writes arriving while it is prepared are
// held too (the phase is `deliver` until it is sent) and go after its turn.
const sendHeld = async (
  s: Seq,
  run: Run,
  writes: HeldWrite[],
  out: Batch,
  startsTurn: boolean,
): Promise<boolean> => {
  if (!(await sendOrEnd(s, run, out, startsTurn))) return false;
  run.inFlight = writes.map((w) => w.seq);
  run.phase = waiting(s, run).length > 0 ? 'deliver' : 'batch';
  return true;
};

// The next held command alone, then the held writes as one turn; false when nothing is left or
// nothing could be sent, the sequence then ended.
const deliverNext = async (s: Seq, run: Run, startsTurn = true): Promise<boolean> => {
  const all = waiting(s, run);
  const command = all.find((w) => w.kind === 'command');
  const writes = all.filter((w) => w.kind === 'write');
  clear(run);
  run.phase = 'deliver';
  if (command !== undefined) {
    const out = { ...command, from: heldBatch.fromOf(command.sender), seqs: [command.seq] };
    if (!(await sendHeld(s, run, [command], out, startsTurn))) return false;
    arm(s, run, s.limits.commandMs, () => afterCommand(s, run));
    return true;
  }
  if (writes.length === 0) {
    finish(s, run);
    return false;
  }
  return sendHeld(s, run, writes, heldBatch.batch(writes), startsTurn);
};

// 30 seconds after a held command, if it started no turn (a local command with no `result`), what
// is held next goes, or the exchange ends. If its turn is running, that turn's end sends what is
// next, so the session stays running until the last turn ends.
const afterCommand = async (s: Seq, run: Run): Promise<void> => {
  if (s.host.started()) return;
  taken(s, run);
  const closes = s.host.closes();
  if (!(await deliverNext(s, run)) && s.host.closes() === closes) s.host.idle();
};

// Who a resume turn is for: the daemon's own only when every turn the warning saw end was `{self}`
// alone. Otherwise the operator and the managers they name, so it is gated and routed as they
// were; a turn with no sender, or one a wake, PR or script started, gives none, which still
// reports and routes to the nearest live ancestor but settles no wake or PR of its own.
const resumeSenders = (turns: readonly (readonly string[])[]): SendFrom[] | null => {
  const own = turns.every((t) => t.length > 0 && t.every((source) => source === 'self'));
  if (own) return null;
  const sources = [...new Set(turns.flat())];
  return sources.flatMap((source): SendFrom[] => {
    if (source === 'operator') return ['operator'];
    return source.startsWith('manager:') ? [{ manager: source.slice('manager:'.length) }] : [];
  });
};

// The resume turn after a compaction a turn's end set off, with nothing held: its turn runs as a
// batch, so its end is the exchange's end and writes meanwhile pass (#135). It is for whoever the
// warned turn was for, so a managed session reports it and a silent stop wakes the manager (ADR
// 0063 § 6.4); with no such sender it is the daemon's own.
const sendResume = async (s: Seq, run: Run): Promise<boolean> => {
  run.phase = 'batch';
  const { seq } = s.host.logUser(nudgeTexts.resume);
  // Its own row pairs with the daemon's source, last, so no read names it a sender's message.
  const own = run.senders === null || run.senders.length === 0 ? [] : ['other' as const];
  const senders = run.senders === null ? {} : { senders: [...run.senders, ...own], seqs: [seq] };
  const out = { prompt: nudgeTexts.resume, files: [], from: 'other' as const, ...senders };
  return sendOrEnd(s, run, out, true);
};

type Outcome = 'succeeded' | 'failed' | 'errored';

// The compaction step ended. An errored one (an API error, a usage limit) writes no column and
// routes nothing, so the sequence runs again at the next turn-starting write.
const endCompaction = async (s: Seq, run: Run, outcome: Outcome): Promise<boolean> => {
  const { held, session, tracker } = s.host;
  clear(run);
  const writes = held.held(session);
  // A `chain` manager's trigger follows its compaction, a manager's `/compact` to it included.
  const ran = tracker.auto?.ran(session, outcome, run.auto) ?? outcome;
  const counted = run.auto ? ran : outcome;
  if (counted !== 'errored' && run.managerSent === null) {
    const seen = contextLevel.max(run.seen, levelNow(s));
    tracker.sequenceEnded(session, { outcome: counted, seen });
    held.setSkipNudge(session, false);
  }
  skipTo(s, run, s.host.lastSeq());
  run.phase = 'deliver';
  persist(s, run);
  if (outcome === 'succeeded' && run.resume && writes.length === 0) return sendResume(s, run);
  return deliverNext(s, run);
};

export const sequenceSteps: {
  begin: typeof begin;
  managerCompact: typeof managerCompact;
  dropUnsent: typeof dropUnsent;
  sendNudge: typeof sendNudge;
  dropInFlight: typeof dropInFlight;
  afterNudge: typeof afterNudge;
  deliverNext: typeof deliverNext;
  endCompaction: typeof endCompaction;
} = {
  begin,
  managerCompact,
  dropUnsent,
  sendNudge,
  dropInFlight,
  afterNudge,
  deliverNext,
  endCompaction,
};
