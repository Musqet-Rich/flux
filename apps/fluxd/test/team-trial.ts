import { join } from 'node:path';

import { random } from '../src/log/test/random.ts';
import { entriesIn } from './entries-in.ts';
import { type MortalTeam, mortalTeam } from './mortal-team.ts';
import { rounds } from './rounds.ts';
import { trialRules } from './trial-rules.ts';
import { type TrialRun, trialSteps } from './trial-steps.ts';

const second = 1000;

export interface TeamTrial {
  // What was done to the team, one after the other.
  readonly steps: readonly string[];
  // What went against the rules, and who did not come to rest.
  readonly wrong: readonly string[];
  // How often fluxd was killed, and how many wakes were given.
  readonly kills: number;
  readonly wakes: number;
}

// In looks of half a minute each: more than an hour, which is as far back as any pause goes.
const longest = 150;

const sendAll = ({ box }: TrialRun, to: Iterable<string>, text: string): void => {
  for (const one of to) box().send(one, text);
};

// Whatever was done to it before, all is told in the end.
const inPeace = async (run: TrialRun, startAgain: MortalTeam['startAgain']): Promise<void> => {
  const { team } = run;
  // It lets go of what is held, and lifts each Stop.
  sendAll(run, team.all, 'the last');
  await trialSteps.comeToRest(run, longest);
  // Each Lead fails, all of their members report, and fluxd starts again before anybody is woken for it.
  sendAll(run, team.members.keys(), 'fail now');
  await rounds(60);
  sendAll(run, team.builders, 'once more');
  await rounds(60);
  await startAgain(180 * second);
  await trialSteps.comeToRest(run, longest);
  // Once more without that, so nothing but the reports themselves can tell that a wake is due, and to
  // another Director, which nobody else writes to. Then the first one is it again.
  trialSteps.direct(run, false);
  sendAll(run, team.builders, 'and again');
  await trialSteps.comeToRest(run, longest);
  trialSteps.direct(run, false);
  sendAll(run, team.builders, 'the very last');
  await trialSteps.comeToRest(run, longest);
};

// A team that works for so many steps while anything happens, and then in peace until all is told.
export const teamTrial = async (
  folder: string,
  seed: number,
  count: number,
): Promise<TeamTrial> => {
  const dice = random(seed);
  const { run, read, texts, kills, startAgain, calmDown, close } = mortalTeam(dice, folder);
  const { team, box, dying, steps } = run;
  sendAll(run, team.all, 'begin');
  const goOn = async (left: number): Promise<void> => {
    if (dying.isDead()) await startAgain(dice.pick([0, 10, 180]) * second);
    if (left === 0) return;
    trialSteps.happen(run);
    await rounds(dice.below(12));
    await goOn(left - 1);
  };
  await goOn(count);
  calmDown();
  trialSteps.direct(run, false);
  // The last kill can come after the last look at that, and one that is dead hears nobody.
  if (dying.isDead()) await startAgain(0);
  await inPeace(run, startAgain);
  const entries = entriesIn(join(folder, 'log.db'));
  const isOut = team.all.filter((one) => !trialSteps.isAtRest(run, one));
  const wakes = box()
    .bodies('queue')
    .filter(({ what }) => what === 'wake');
  await close();
  return {
    steps,
    kills: kills(),
    wakes: wakes.length,
    wrong: [
      ...isOut.map((one) => `${one} is not at rest`),
      ...trialRules({ entries, team, read, texts }),
    ],
  };
};
