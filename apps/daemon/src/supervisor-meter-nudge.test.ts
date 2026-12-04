import { expect, test } from 'vitest';

import { nudgeHarness } from '../test/nudge-harness.ts';
import { nudgeTexts } from './nudge-texts.ts';
import type { Context } from './supervisor-context.ts';
import { supervisorMeter } from './supervisor-meter.ts';

// The session meter beside the nudge sequence (ADR 0042 § 20): the sequence runs exactly as it
// does with the meter off, its own steps and the write it held go out without the line, and its
// turns are neither time nor tokens on the task.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

test('with the meter on, the sequence and its held write go out as they would without it', async () => {
  const h = await nudgeHarness('compact-manual');
  h.sessions.setMeter('s1', true);
  await h.supervisor.send('Reply with the single word ok.', [], [], null, [], 'operator');
  await until(() => h.sent().length === 1);
  await until(() => h.supervisor.state() === 'idle');
  await h.supervisor.send('carry on', [], [], null, [], 'operator');
  await until(() => h.sent().length === 4);
  await until(() => h.supervisor.state() === 'idle');
  await h.supervisor.send('next', [], [], null, [], 'operator');
  await until(() => h.sent().length === 5);
  expect(h.sent()).toEqual([
    'Reply with the single word ok.',
    nudgeTexts.nudge(19_535),
    `/compact ${nudgeTexts.staleFocus}`,
    'carry on',
    'next\n\nmeter: ctx 19k / 15k',
  ]);
  await h.supervisor.close();
});

// The supervisor's state the meter reads, with a clock the test moves.
const meterState = () => {
  const clock = { now: 0 };
  const ctx = { run: null, now: () => clock.now } as unknown as Context;
  return { ctx, clock };
};

test("a held write's clock starts at its own turn's first reading; the sequence's are not counted", () => {
  const { ctx, clock } = meterState();
  supervisorMeter.wrote(ctx, 'carry on', true, true);
  clock.now = 60_000;
  supervisorMeter.reading(ctx, 50_000, true);
  expect(ctx.run).toEqual({ at: 0, tokens: 0, held: true });
  clock.now = 120_000;
  supervisorMeter.reading(ctx, 20_000, false);
  supervisorMeter.reading(ctx, 21_000, false);
  expect(ctx.run).toEqual({ at: 120_000, tokens: 41_000, held: false });
});

test('a skill starts a run; a setting command does not', () => {
  const { ctx } = meterState();
  supervisorMeter.wrote(ctx, '/model claude-opus-5', true, false);
  expect(ctx.run).toBeNull();
  supervisorMeter.wrote(ctx, '/review-pr 12', true, false);
  expect(ctx.run).toEqual({ at: 0, tokens: 0, held: false });
});
