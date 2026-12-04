import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { sequenceHarness } from '../test/sequence-host.ts';
import type { HeldWrite } from './create-held-store.ts';
import { nudgeTexts } from './nudge-texts.ts';

// A nudge sequence (ADR 0042 § 20) before its nudge goes, over the real tracker and stores with
// the supervisor's side recorded: a turn the harness started while the notes file was prepared
// runs first and is waited for, within the step limit; a turn ending during the preparation moves
// nothing on; and a flux_compact in that time does not lock the focus.

afterEach(() => {
  vi.useRealTimers();
});

const ended = { fromSend: true, unconsumed: false, errored: false };
const operator = { kind: 'operator' } as const;

type Harness = ReturnType<typeof sequenceHarness>;

// A write logged as the supervisor logs a held one, then held.
const holdWrite = async (h: Harness, text: string, sender: HeldWrite['sender'], start = false) => {
  const seq = h.tracker.log.append('s1', {
    type: 'msg.user',
    payload: { text, deferred: true },
  }).seq;
  const kind = nudgeTexts.kindOf(text);
  await h.sequence.hold({ seq, sender, kind, prompt: text, files: [] }, start);
  return seq;
};

test('a turn the harness started while the notes file was prepared runs first; the nudge goes at its end', async () => {
  const h = sequenceHarness();
  h.read(200_000);
  h.setStarted(true);
  await holdWrite(h, 'carry on', operator, true);
  expect(h.delivered).toEqual([]);
  // In that turn only the ask is refused, as in any harness-started turn in the sequence.
  expect(h.sequence.refusal('notify')).toBeNull();
  expect(h.sequence.refusal('ask')).toBe(nudgeTexts.notNowAsk);
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false })).toBe(true);
  expect(h.delivered.map((d) => d.prompt)).toEqual([nudgeTexts.nudge(200_000)]);
  expect(h.sequence.refusal('notify')).toBe(nudgeTexts.notNow);
  await h.sequence.turnEnded(ended);
  expect(h.delivered.at(-1)?.prompt).toBe(`/compact ${nudgeTexts.staleFocus}`);
});

test('a turn that ends while the notes file is prepared does not advance the sequence', async () => {
  const h = sequenceHarness();
  h.read(200_000);
  const holding = holdWrite(h, 'carry on', operator, true);
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false })).toBe(true);
  await holding;
  expect(h.delivered.map((d) => d.prompt)).toEqual([nudgeTexts.nudge(200_000)]);
});

test("a harness turn's flux_compact before the nudge records its focus without locking it", async () => {
  const h = sequenceHarness();
  h.read(200_000);
  h.setStarted(true);
  await holdWrite(h, 'carry on', operator, true);
  expect(h.sequence.compact('from the harness turn')).toBe(true);
  await h.sequence.turnEnded({ ...ended, fromSend: false });
  // The notes turn writes its notes, and its own call is the one that counts.
  await mkdir(join(h.host.worktree, '.flux'), { recursive: true });
  await writeFile(join(h.host.worktree, '.flux', 'state.md'), 'notes');
  expect(h.sequence.compact('read .flux/state.md first')).toBe(true);
  expect(h.sequence.compact('a second call')).toBe(true);
  await h.sequence.turnEnded(ended);
  expect(h.delivered.at(-1)?.prompt).toBe('/compact read .flux/state.md first');
});

test('the wait for a harness turn before the nudge is bounded by the step limit', async () => {
  vi.useFakeTimers();
  const h = sequenceHarness({ stepMs: 100, commandMs: 30_000 });
  h.read(200_000);
  h.setStarted(true);
  await holdWrite(h, 'carry on', operator, true);
  expect(h.delivered).toEqual([]);
  await vi.advanceTimersByTimeAsync(100);
  expect(h.interrupts).toHaveLength(1);
  // The interrupted agent's exit sends the nudge to the next process.
  expect(await h.sequence.exited('other')).toBe(true);
  expect(h.delivered.map((d) => d.prompt)).toEqual([nudgeTexts.nudge(200_000)]);
});
