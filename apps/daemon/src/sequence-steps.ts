import { contextLevel } from './context-level.ts';
import type { HeldWrite } from './create-held-store.ts';
import { dropHeldWrites } from './drop-held-writes.ts';
import type { Batch } from './held-batch.ts';
import { heldBatch } from './held-batch.ts';
import { notesFile } from './notes-file.ts';
import { nudgeTexts } from './nudge-texts.ts';
import type { Run, Seq } from './sequence-run.ts';
import { sequenceRun } from './sequence-run.ts';

// A nudge sequence's steps (create-context-sequence.ts): the nudge, the compaction the daemon
// sends itself, and the held writes after it.

const { abandon, arm, armStep, clear, finish, levelNow, persist, skipTo } = sequenceRun;

// A step's own message, logged and sent; its limit starts once it is sent. The limit flag is the
// step's own, so a later crash is never taken for an earlier step's limit.
const sendStep = async (s: Seq, run: Run, text: string): Promise<void> => {
  run.limit = false;
  run.from = s.host.logUser(text).seq;
  run.step = run.from;
  if (await s.host.deliver(text, [], 'other', true)) armStep(s, run);
  else abandon(s, run);
};

const sendCompact = async (s: Seq, run: Run, focus: string): Promise<void> => {
  run.phase = 'compact';
  run.compacting = false;
  run.reading = false;
  persist(s, run);
  await sendStep(s, run, `/compact ${focus}`);
};

// An archive or restart while git ran leaves no sequence row and spawns no agent for it.
const begin = async (s: Seq): Promise<void> => {
  const run = sequenceRun.fresh('nudge', levelNow(s));
  s.run = run;
  const closes = s.host.closes();
  const record = s.host.record();
  await notesFile.exclude(s.host.worktree);
  run.notes = await notesFile.stamp(s.host.worktree);
  if (s.host.closes() !== closes || s.run !== run) {
    abandon(s, run);
    return;
  }
  if (notesFile.readOnly(record.tools)) {
    await sendCompact(s, run, nudgeTexts.staleFocus);
    return;
  }
  persist(s, run);
  await sendStep(s, run, nudgeTexts.nudge(record.contextTokens ?? 0));
};

// The notes turn ended (or ran past its limit): the compaction goes out whatever the turn did,
// with the focus it recorded only if it wrote its notes.
const afterNudge = async (s: Seq, run: Run): Promise<void> => {
  skipTo(s, run, s.host.lastSeq());
  const after = await notesFile.stamp(s.host.worktree);
  const focus = notesFile.changed(run.notes, after)
    ? (run.focus ?? nudgeTexts.defaultFocus)
    : nudgeTexts.staleFocus;
  await sendCompact(s, run, focus);
};

// Held writes sent as one input, each unheld once it is. If sending fails (the agent cannot be
// spawned), every held write is dropped as for any write that will never be delivered, so each
// sender is told and the operator is offered theirs back as a draft. False when nothing went.
const sendHeld = async (
  s: Seq,
  run: Run,
  writes: HeldWrite[],
  out: Batch,
  startsTurn: boolean,
): Promise<boolean> => {
  const { held, session } = s.host;
  try {
    if (!(await s.host.deliver(out.prompt, out.files, out.from, startsTurn))) {
      abandon(s, run);
      return false;
    }
  } catch {
    dropHeldWrites(s.host.drops, session, 'delivery failed');
    finish(s, run);
    return false;
  }
  for (const write of writes) held.unhold(session, write.seq);
  return true;
};

// The next held command alone, then the held writes as one turn; false when nothing is left.
const deliverNext = async (s: Seq, run: Run, startsTurn = true): Promise<boolean> => {
  const all = s.host.held.held(s.host.session);
  const command = all.find((w) => w.kind === 'command');
  const writes = all.filter((w) => w.kind === 'write');
  clear(run);
  if (command !== undefined) {
    run.phase = all.length > 1 ? 'deliver' : 'batch';
    const out = { ...command, from: heldBatch.fromOf(command.sender) };
    if (!(await sendHeld(s, run, [command], out, startsTurn))) return false;
    if (writes.length > 0) arm(s, run, s.limits.commandMs, () => deliverLater(s, run));
    else if (run.phase === 'batch') arm(s, run, s.limits.commandMs, () => noTurnFrom(s, run));
    return true;
  }
  if (writes.length === 0) {
    finish(s, run);
    return false;
  }
  run.phase = 'batch';
  return sendHeld(s, run, writes, heldBatch.batch(writes), startsTurn);
};

// The next held command, or the batch, 30 seconds after the last, so a steer never waits long. It
// starts a turn of its own unless the command's turn is still running.
const deliverLater = async (s: Seq, run: Run): Promise<void> => {
  if (s.run !== run) return;
  await deliverNext(s, run, !s.host.started());
};

// A held command that started no turn (a local command with no `result`) ends the sequence.
const noTurnFrom = (s: Seq, run: Run): Promise<void> => {
  if (s.run === run && !s.host.started()) {
    finish(s, run);
    s.host.idle();
  }
  return Promise.resolve();
};

type Outcome = 'succeeded' | 'failed' | 'errored';

// The compaction step ended. An errored one (an API error, a usage limit) writes no column and
// pushes nothing, so the sequence runs again at the next turn-starting write.
const endCompaction = async (
  s: Seq,
  run: Run,
  outcome: Outcome,
  cause: string,
): Promise<boolean> => {
  const { held, session, tracker } = s.host;
  clear(run);
  const writes = held.held(session);
  if (outcome !== 'errored') {
    const fold = writes.length === 0 || writes.some((w) => w.sender.kind === 'operator');
    const seen = contextLevel.max(run.seen, levelNow(s));
    tracker.sequenceEnded(session, { outcome, seen, cause, fold });
    held.setSkipNudge(session, false);
  }
  skipTo(s, run, s.host.lastSeq());
  run.phase = 'deliver';
  persist(s, run);
  return deliverNext(s, run);
};

const causes = {
  boundary: 'no compaction boundary',
  crash: 'the agent crashed',
  limit: "the daemon's 10-minute limit",
};

export const sequenceSteps: {
  begin: typeof begin;
  afterNudge: typeof afterNudge;
  deliverNext: typeof deliverNext;
  endCompaction: typeof endCompaction;
  causes: typeof causes;
} = { begin, afterNudge, deliverNext, endCompaction, causes };
