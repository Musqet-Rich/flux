import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { sequenceHarness } from '../test/sequence-host.ts';
import { nudgeTexts } from './nudge-texts.ts';

// The daemon's own compaction (ADR 0063 § 6) step by step: the warning sent into the running turn
// once its context passes the threshold, the compaction at that turn's end with no notes turn,
// and the resume turn for whoever the warned turn was for.

const limits = { stepMs: 600_000, commandMs: 30_000, warns: true };
const ended = { fromSend: true, unconsumed: false, errored: false, sources: ['manager:m1'] };
const m1 = { manager: 'm1' };

// A turn the manager's write started, running, read over the threshold.
const warned = async (h = sequenceHarness(limits)) => {
  h.setStarted(true);
  h.read(200_000);
  await h.sequence.reading();
  return h;
};

// The running turn ends, as the supervisor sees it: no turn has started since.
const end = (h: ReturnType<typeof sequenceHarness>, over: Partial<typeof ended> = {}) => {
  h.setStarted(false);
  return h.sequence.turnEnded({ ...ended, ...over });
};

const compactTurn = async (h: ReturnType<typeof sequenceHarness>) => {
  h.sequence.line({ events: [], compacting: true });
  h.sequence.line({ events: [], compacted: { postTokens: 30_000 } });
  h.tracker.tracker.compacted('s1', 30_000);
  return h.sequence.turnEnded(ended);
};

// Each write's text differs, so its size or time does too.
let written = 0;

const notes = async (h: ReturnType<typeof sequenceHarness>): Promise<void> => {
  written += 1;
  await mkdir(join(h.host.worktree, '.flux'), { recursive: true });
  await writeFile(join(h.host.worktree, '.flux', 'state.md'), `next: step ${String(written)}\n`);
};

test('crossing the threshold in a running turn sends one warning into it, skipped by a read', async () => {
  const h = await warned();
  expect(h.delivered).toEqual([
    { prompt: nudgeTexts.warning(200_000), from: 'other', starts: false },
  ]);
  // A second reading in the same turn, or a higher one, warns no more.
  h.read(220_000);
  await h.sequence.reading();
  expect(h.delivered).toHaveLength(1);
  const row = h.host.lastSeq();
  expect(h.host.held.skips('s1')).toEqual([[row, row]]);
  // The warning holds nothing and refuses nothing: the turn goes on and reports as usual.
  expect(h.sequence.active()).toBe(false);
  expect(h.sequence.refusal('report')).toBeNull();
  expect(h.sequence.admit('also', 'operator', false)).toBe('pass');
});

test("the warned turn's end sends the compaction at once, after its report, with no notes turn", async () => {
  const h = await warned();
  await notes(h);
  // The turn reports before it ends (the gate makes sure of it); the compaction comes after.
  const report = h.tracker.log.append('s1', {
    type: 'report',
    payload: {
      kind: 'progress',
      status: 'half done',
      needs: 'none',
      next: 'the rest',
    },
  });
  expect(await end(h)).toBe(true);
  expect(h.delivered.map((d) => d.prompt)).toEqual([
    nudgeTexts.warning(200_000),
    `/compact ${nudgeTexts.defaultFocus}`,
  ]);
  const rows = h.tracker.log.read('s1', report.seq).events;
  expect(rows.map((e) => e.payload)).toContainEqual({
    text: `/compact ${nudgeTexts.defaultFocus}`,
  });
});

test("the compaction's end starts one resume turn for the warned turn's senders", async () => {
  const h = await warned();
  await end(h);
  expect(await compactTurn(h)).toBe(true);
  expect(h.delivered.at(-1)).toEqual({
    prompt: nudgeTexts.resume,
    from: 'other',
    starts: true,
  });
  // The manager's, so the gate asks it to report and a silent stop wakes the manager; its own row
  // pairs with the daemon's source.
  expect(h.senders.at(-1)).toEqual([m1, 'other']);
  // The resume turn's end is the exchange's: no second resume, and the warning is spent.
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(h.delivered.filter((d) => d.prompt === nudgeTexts.resume)).toHaveLength(1);
});

test('notes not written since the warning send the compaction told they may be stale', async () => {
  const h = sequenceHarness(limits);
  await notes(h);
  await warned(h);
  await end(h);
  expect(h.delivered.at(-1)?.prompt).toBe(`/compact ${nudgeTexts.staleFocus}`);
});

test("a turn of the daemon's own, warned, resumes as its own too", async () => {
  const h = sequenceHarness(limits);
  h.setStarted(true);
  h.read(200_000);
  await h.sequence.reading();
  await end(h, { fromSend: false, sources: ['self'] });
  await compactTurn(h);
  expect(h.delivered.at(-1)?.prompt).toBe(nudgeTexts.resume);
  expect(h.senders.at(-1)).toBeUndefined();
});

// The senders of the resume after a warned turn with these sources.
const resumed = async (sources: string[]) => {
  const h = await warned();
  await end(h, { fromSend: sources.length > 0, sources });
  await compactTurn(h);
  return h.senders.at(-1);
};

// A wake, PR or script turn, or one the harness started, names no manager, but its resume still
// reports and routes to the nearest live ancestor rather than running as the daemon's own.
test('a warned turn with no operator or manager resumes for no sender, not as the box', async () => {
  const senders = await Promise.all([['pr'], ['wake'], []].map((sources) => resumed(sources)));
  expect(senders).toEqual([[], [], []]);
});

test('a warning still waiting for its own turn is acted on there, not at the turn it missed', async () => {
  const h = await warned();
  expect(await end(h, { unconsumed: true })).toBe(false);
  expect(h.delivered).toHaveLength(1);
  // Its own turn (the daemon's notes turn in effect) ends: the compaction goes, no notes turn.
  expect(await end(h, { sources: ['self'] })).toBe(true);
  expect(h.delivered.at(-1)?.prompt).toMatch(/^\/compact /u);
  await compactTurn(h);
  expect(h.senders.at(-1)).toEqual([m1, 'other']);
});

test("a warning carried into an operator's turn resumes for both senders", async () => {
  const h = await warned();
  await end(h, { unconsumed: true });
  await end(h, { sources: ['operator'] });
  await compactTurn(h);
  expect(h.senders.at(-1)).toEqual([m1, 'operator', 'other']);
});

test('a warning not acted on by the turn after its own goes, so a later turn is warned afresh', async () => {
  const h = await warned();
  expect(await end(h, { unconsumed: true })).toBe(false);
  expect(await end(h, { unconsumed: true })).toBe(false);
  await warned(h);
  expect(h.delivered.map((d) => d.prompt)).toEqual([
    nudgeTexts.warning(200_000),
    nudgeTexts.warning(200_000),
  ]);
});

test('a write arriving during the compaction is held and goes after it, in order', async () => {
  const h = await warned();
  await end(h);
  expect(h.sequence.admit('first', 'operator', true)).toBe('hold');
  await h.sequence.hold(
    {
      seq: 90,
      sender: { kind: 'operator' },
      kind: 'write',
      prompt: 'first',
      files: [],
    },
    false,
  );
  await h.sequence.hold(
    {
      seq: 91,
      sender: { kind: 'operator' },
      kind: 'write',
      prompt: 'second',
      files: [],
    },
    false,
  );
  await compactTurn(h);
  // The held writes start the next turn, so no resume is sent.
  expect(h.delivered.at(-1)?.prompt).toBe('first\n\nsecond');
  expect(h.delivered.map((d) => d.prompt)).not.toContain(nudgeTexts.resume);
});

test('no warning between turns, in a sequence, to a read-only session, or with warnings off', async () => {
  const idle = sequenceHarness(limits);
  idle.read(200_000);
  await idle.sequence.reading();
  const readOnly = sequenceHarness(limits, { mode: 'none' });
  readOnly.setStarted(true);
  readOnly.read(200_000);
  await readOnly.sequence.reading();
  const off = sequenceHarness();
  off.setStarted(true);
  off.read(200_000);
  await off.sequence.reading();
  const under = sequenceHarness(limits);
  under.setStarted(true);
  under.read(10_000);
  await under.sequence.reading();
  for (const h of [idle, readOnly, off, under]) expect(h.delivered).toEqual([]);
  // Inside a sequence (the notes turn here) a reading warns nothing either.
  const inSequence = sequenceHarness(limits);
  inSequence.read(200_000);
  inSequence.sequence.admit('go', 'operator', true);
  await inSequence.sequence.hold(
    {
      seq: 1,
      sender: { kind: 'operator' },
      kind: 'write',
      prompt: 'go',
      files: [],
    },
    true,
  );
  inSequence.setStarted(true);
  await inSequence.sequence.reading();
  expect(inSequence.delivered.map((d) => d.prompt)).toEqual([nudgeTexts.nudge(200_000)]);
});

test('an unwarned turn a write started leaves the compaction to the next write', async () => {
  const h = sequenceHarness();
  h.read(200_000);
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(h.delivered).toEqual([]);
  expect(h.sequence.admit('carry on', 'operator', true)).toBe('start');
});

// An unwarned turn the harness started (a PR's, say) ends over the threshold: the notes turn, the
// compaction and the resume turn follow, and the resume turn is gated and routed as that turn was.
test('an unwarned turn the harness started resumes for its own sources, not as the box', async () => {
  const h = sequenceHarness();
  h.read(200_000);
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false, sources: ['pr'] })).toBe(true);
  expect(h.delivered.at(-1)?.prompt).toBe(nudgeTexts.nudge(200_000));
  await end(h, { sources: ['self'] });
  expect(h.delivered.at(-1)?.prompt).toMatch(/^\/compact /u);
  await compactTurn(h);
  expect(h.delivered.at(-1)?.prompt).toBe(nudgeTexts.resume);
  expect(h.senders.at(-1)).toEqual([]);
});

test('an exit drops the warning, so the next sequence runs its notes turn', async () => {
  const h = await warned();
  await h.sequence.exited('other');
  h.setStarted(false);
  expect(h.sequence.admit('carry on', 'operator', true)).toBe('start');
  await h.sequence.hold(
    {
      seq: 1,
      sender: { kind: 'operator' },
      kind: 'write',
      prompt: 'carry on',
      files: [],
    },
    true,
  );
  expect(h.delivered.at(-1)?.prompt).toBe(nudgeTexts.nudge(200_000));
});
