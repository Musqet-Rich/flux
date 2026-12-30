import { expect, test } from 'vitest';

import { sharedChecks } from '../../../packages/pretend-fluxd/src/index.ts';
import { appLine } from '../test/app-line.ts';
import { benchAgent, give, long } from '../test/bench-agent.ts';
import { changedRepo } from '../test/changed-repo.ts';
import { runs } from '../test/runs.ts';
import { wholeBox } from '../test/whole-box.ts';

// What fluxd cannot do yet. Whoever builds it takes the check off this list.
const leftOut: Record<string, readonly string[]> = {
  'needs a second box': sharedChecks
    .filter(({ needs }) => needs === 'sleeper')
    .map(({ name }) => name),
  'needs the details of a turn': [
    'a text too long for the log is cut there, and can be fetched whole',
  ],
};
const notYet = Object.values(leftOut).flat();

// The checks that the pretend fluxd passes too, against all of the real one: through a real relay,
// the handshake and the door, with a real log and the scripted agent.
test.each(sharedChecks.filter(({ name }) => !notYet.includes(name)))(
  '$section: $name',
  async ({ run }) => {
    const { relay, app, box, start, home } = await wholeBox();
    await start(runs(benchAgent()));
    const bench = {
      open: appLine(relay, app, box),
      box: box.id,
      agent: 'claude',
      long,
      give,
      changed: () => changedRepo(home),
      patience: 60_000,
    };
    await expect(run(bench)).resolves.toBeUndefined();
  },
  // It writes to a real disk, which other programs may keep busy.
  90_000,
);

test('only checks that exist are left out', () => {
  expect(sharedChecks.map(({ name }) => name)).toEqual(expect.arrayContaining(notYet));
  expect(notYet).toHaveLength(6);
});
