import { expect, test } from 'vitest';

import { autoHarness } from '../test/auto-compact-harness.ts';

// When a `chain` manager under auto-compact is pushed about red (ADR 0042 § 12): a crossing its
// due compaction will fix is held back without being recorded as told, so once auto-compact no
// longer holds it back the next red reading pushes; and the gate decides whether any of it acts.

const { compact, ended, manager, prompts } = autoHarness;
const summaries = (h: ReturnType<typeof manager>): string[] =>
  h.tracker.pushes.map((p) => p.summary);

test("a compaction of the harness's own that switches auto-compact off leaves red to push", () => {
  const h = manager();
  h.read(320_000);
  expect(h.tracker.pushes).toEqual([]);
  h.tracker.tracker.compacted('s1', 250_000);
  h.read(290_000);
  h.read(320_000);
  expect(summaries(h)).toEqual([
    'Context is 320k tokens, past the 300k red line. Compact or clear the session.',
  ]);
});

test("a failure's trigger above red no longer holds back the red crossing", async () => {
  const h = manager();
  h.read(285_000);
  await h.sequence.turnEnded(ended);
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(autoHarness.row(h)).toMatchObject({ uncapped: 1, trigger_tokens: 335_000 });
  h.read(310_000);
  expect(summaries(h)).toEqual([
    'Context is 310k tokens, past the 300k red line. Compact or clear the session.',
  ]);
});

test('with the chain gate closed a chain session is nudged as before, never auto-compacted', async () => {
  const h = manager('claude', false);
  h.read(120_000);
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  h.read(200_000);
  expect(h.sequence.admit('carry on', 'operator', true)).toBe('start');
  expect(prompts(h)).not.toContain(compact);
});
