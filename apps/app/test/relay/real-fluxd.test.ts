import type { OpenLine } from '@flux/pretend-fluxd';
import { sharedChecks } from '@flux/pretend-fluxd';
import { expect, test } from 'vitest';

import { benchAgent } from '../../../fluxd/test/bench-agent.ts';
import { benchWords } from '../../../fluxd/test/bench-words.ts';
import { changedRepo } from '../../../fluxd/test/changed-repo.ts';
import { runs } from '../../../fluxd/test/runs.ts';
import { appAtFluxd } from './box-of-fluxd.ts';

// What fluxd cannot do yet, as its own list says (apps/fluxd/src/shared-checks.test.ts). Whoever
// builds it takes the check off both.
const notYet: readonly string[] = [
  'a steer goes into the turn that runs',
  'what waits can be edited, removed or sent now',
  'a turn that opens takes all steers that wait, in order',
  'the order of the queue goes to who has the session open',
  'a text too long for the log is cut there, and can be fetched whole',
];
const oneBox = sharedChecks.filter(({ needs }) => needs !== 'sleeper');

// The checks that the pretend fluxd passes too, through the app's own line, the real relay and all
// of the real fluxd: what the app was built on is what it gets.
test.each(oneBox.filter(({ name }) => !notYet.includes(name)))(
  '$section: $name',
  async ({ run }) => {
    const { start, seam, box, said, home } = await appAtFluxd();
    await start(runs(benchAgent()));
    const bench = {
      // The checks send what no app of today would, so theirs takes more.
      open: (events: Parameters<typeof seam.open>[0]) => seam.open(events) as unknown as OpenLine,
      box: box.id,
      agent: 'claude',
      long: benchWords.long,
      give: benchWords.give,
      changed: () => changedRepo(home),
      patience: 60_000,
    };
    await expect(run(bench)).resolves.toBeUndefined();
    expect(said).toEqual([]);
  },
  // It writes to a real disk, which other programs may keep busy.
  90_000,
);

test('only checks that exist are left out', () => {
  expect(oneBox.map(({ name }) => name)).toEqual(expect.arrayContaining([...notYet]));
});
