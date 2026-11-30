import { contextLevel } from './context-level.ts';
import { heldBatch } from './held-batch.ts';
import { notesFile } from './notes-file.ts';
import { nudgeTexts } from './nudge-texts.ts';
import type { Run, Seq } from './sequence-run.ts';
import { sequenceRun } from './sequence-run.ts';

// A nudge sequence's steps (create-context-sequence.ts): the nudge, the compaction the daemon
// sends itself, and the held writes after it.

const { arm, armStep, clear, finish, levelNow, persist } = sequenceRun;

const sendCompact = async (s: Seq, run: Run, focus: string): Promise<void> => {
  run.phase = 'compact';
  run.compacting = false;
  run.reading = false;
  persist(s, run);
  const text = `/compact ${focus}`;
  const event = s.host.logUser(text);
  if (run.from === 0) run.from = event.seq;
  await s.host.deliver(text, [], 'other', true);
  armStep(s, run);
};

const begin = async (s: Seq): Promise<void> => {
  const run = sequenceRun.fresh('nudge', levelNow(s));
  s.run = run;
  const record = s.host.record();
  await notesFile.exclude(s.host.worktree);
  run.notes = await notesFile.stamp(s.host.worktree);
  if (notesFile.readOnly(record.tools)) {
    await sendCompact(s, run, nudgeTexts.staleFocus);
    return;
  }
  persist(s, run);
  const text = nudgeTexts.nudge(record.contextTokens ?? 0);
  run.from = s.host.logUser(text).seq;
  await s.host.deliver(text, [], 'other', true);
  armStep(s, run);
};

// The notes turn ended (or ran past its limit): the compaction goes out whatever the turn did,
// with the focus it recorded only if it wrote its notes.
const afterNudge = async (s: Seq, run: Run): Promise<void> => {
  const after = await notesFile.stamp(s.host.worktree);
  const focus = notesFile.changed(run.notes, after)
    ? (run.focus ?? nudgeTexts.defaultFocus)
    : nudgeTexts.staleFocus;
  await sendCompact(s, run, focus);
};

// The next held command alone, then the held writes as one turn; false when nothing is left.
const deliverNext = async (s: Seq, run: Run, startsTurn = true): Promise<boolean> => {
  const { held, session } = s.host;
  const all = held.held(session);
  const command = all.find((w) => w.kind === 'command');
  const writes = all.filter((w) => w.kind === 'write');
  clear(run);
  if (command !== undefined) {
    held.unhold(session, command.seq);
    run.phase = all.length > 1 ? 'deliver' : 'batch';
    await s.host.deliver(
      command.prompt,
      command.files,
      heldBatch.fromOf(command.sender),
      startsTurn,
    );
    if (writes.length > 0) arm(s, run, s.limits.commandMs, () => deliverLater(s, run));
    else if (run.phase === 'batch') arm(s, run, s.limits.commandMs, () => noTurnFrom(s, run));
    return true;
  }
  if (writes.length === 0) {
    finish(s, run);
    return false;
  }
  const out = heldBatch.batch(writes);
  held.release(session);
  run.phase = 'batch';
  await s.host.deliver(out.prompt, out.files, out.from, startsTurn);
  return true;
};

// The next held command, or the batch, 30 seconds after the last, so a steer never waits long.
const deliverLater = async (s: Seq, run: Run): Promise<void> => {
  await deliverNext(s, run, false);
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
  if (run.from > 0) held.addSkip(session, run.from, s.host.lastSeq());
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
