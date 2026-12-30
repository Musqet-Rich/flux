import { teamRole } from '@flux/protocol';

import {
  type Bench,
  type SharedCheck,
  sharedChecks,
} from '../../../packages/pretend-fluxd/src/index.ts';
import type { BoxOptions } from '../src/start-box.ts';
import { appLine } from './app-line.ts';
import { benchWords } from './bench-words.ts';
import { changedRepo } from './changed-repo.ts';
import { wholeBox } from './whole-box.ts';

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

// Runs one against all of the real fluxd: through a real relay, the handshake and the door, with a
// real log. `through` may put something between the two.
const run = async (
  { run: check }: SharedCheck,
  agent: string,
  runs: Required<Pick<BoxOptions, 'runs'>>,
  through: (bench: Bench) => Bench = (bench) => bench,
): Promise<void> => {
  const { relay, app, box, start, home } = await wholeBox();
  await start(runs);
  const bench = {
    open: appLine(relay, app, box),
    box: box.id,
    agent,
    long: benchWords.long,
    give: benchWords.give,
    changed: () => changedRepo(home),
    patience: 60_000,
  };
  await check(through(bench));
};

const all = sharedChecks.filter(({ name }) => !notYet.includes(name));

// With this agent. Not every kind may lead a team, and then there is no team to check.
const allFor = (agent: string): SharedCheck[] => {
  const mayLead = teamRole.mayHold(agent, 'director') && teamRole.mayHold(agent, 'lead');
  return all.filter(({ needs }) => mayLead || needs !== 'leader');
};

export const checkWith = {
  all,
  allFor,
  notYet,
  // In ms. It writes to a real disk, which other programs may keep busy.
  atMost: 90_000,
  run,
};
