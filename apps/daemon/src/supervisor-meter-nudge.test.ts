import { expect, test } from 'vitest';

import { nudgeHarness } from '../test/nudge-harness.ts';
import { nudgeTexts } from './nudge-texts.ts';

// The session meter beside the nudge sequence (ADR 0042 § 20): the sequence runs exactly as it
// does with the meter off, and its own steps and the write it held go out without the line. Its
// compaction starts the span again, so its notes turn, counted like any other, leaves nothing in
// the tokens; what remains is the held write's turn.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

test("with the meter on, the sequence's steps and its held write go out as they would without it", async () => {
  const h = await nudgeHarness('compact-manual');
  h.sessions.setMeter('s1', true);
  await h.supervisor.send('Reply with the single word ok.', [], [], null, [], 'operator');
  await until(() => h.sent().length === 1);
  await until(() => h.supervisor.state() === 'idle');
  await h.supervisor.send('carry on', [], [], null, [], 'operator');
  await until(() => h.sent().length === 4);
  await until(() => h.supervisor.state() === 'idle');
  // One reading, the held write's turn: the first turn's and the notes turn's went with the
  // compaction. Read before `next` is sent, whose own turn's reading may land at any time after.
  expect(h.sessions.meterSpan('s1')).toMatchObject({ tokens: 19_535, from: 'compaction' });
  await h.supervisor.send('next', [], [], null, [], 'operator');
  await until(() => h.sent().length === 5);
  expect(h.sent()).toEqual([
    'Reply with the single word ok.\n\nmeter: 0 min since the session started',
    nudgeTexts.nudge(19_535),
    `/compact ${nudgeTexts.staleFocus}`,
    'carry on',
    'next\n\nmeter: ctx 19k / 15k, 0 min and 20k tokens since last compaction',
  ]);
  await h.supervisor.close();
});
