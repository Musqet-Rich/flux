// @full-writes
import { expect, test } from 'vitest';

import { minute } from '../../test/giving-world.ts';
import { notesWorld } from '../../test/notes-world.ts';
import { refusingStore } from '../../test/refusing-store.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { notesOf } from './notes-of.ts';

const hour = 60 * minute;

test('what a fluxd that was killed did not write any more the next one does', async () => {
  const { box, lead, note, turn } = await notesWorld();
  note('first');
  await turn();
  await box().sessions.close();
  // It is as if it had been gone before this.
  note('second');
  const start = (hours: number): Promise<RunningBox> =>
    runningBox(
      scriptedAgent(() => []),
      { in: box().folder, now: () => 1_800_000_000_000 + hours * hour },
    );
  const early = await start(0);
  early.sessions.look();
  expect(notesOf(early.store, lead)).toBe('first');
  const late = await start(1);
  late.sessions.look();
  expect(notesOf(late.store, lead)).toBe('second');
});

test('a full disk keeps them for the next look', async () => {
  const { around, free } = refusingStore('first');
  const { box, note, turn, kept, pass } = await notesWorld({ around });
  note('first');
  await turn();
  expect(kept()).toEqual([]);
  expect(box().troubles).toHaveLength(1);
  free();
  pass(minute);
  expect(kept()).toEqual(['first']);
});
