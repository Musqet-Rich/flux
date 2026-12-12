import { expect, test } from 'vitest';

import { autoHarness } from '../test/auto-compact-harness.ts';

// A `chain` manager under auto-compact near red (ADR 0042 § 12): a failure moves the trigger above
// red, and the gate decides whether any of it acts. Nothing about red is pushed (ADR 0060 § 1).

const { compact, ended, manager, prompts } = autoHarness;

test("a failure's trigger goes above red, and the red crossing after it reaches the router", async () => {
  const h = manager();
  h.read(285_000);
  await h.sequence.turnEnded(ended);
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(autoHarness.row(h)).toMatchObject({ uncapped: 1, trigger_tokens: 335_000 });
  h.read(310_000);
  expect(h.tracker.routed.at(-1)).toEqual(['s1', 'red', 310_000, false]);
});

test('with the chain gate closed a chain session is nudged as before, never auto-compacted', async () => {
  const h = manager('claude', false);
  h.read(120_000);
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  h.read(200_000);
  expect(h.sequence.admit('carry on', 'operator', true)).toBe('start');
  expect(prompts(h)).not.toContain(compact);
});
