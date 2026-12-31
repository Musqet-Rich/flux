import { join } from 'node:path';

import { random } from '../src/log/test/random.ts';
import { entriesIn } from './entries-in.ts';
import { mortalTeam } from './mortal-team.ts';
import { rounds } from './rounds.ts';
import { trialRules } from './trial-rules.ts';
import { trialSteps } from './trial-steps.ts';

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

// A team that works for so many steps while anything happens, and then in peace until all is told.
export const teamTrial = async (
  folder: string,
  seed: number,
  count: number,
): Promise<TeamTrial> => {
  const dice = random(seed);
  const { run, read, kills, startAgain, calmDown, close } = mortalTeam(dice, folder);
  const { team, box, dying, steps } = run;
  for (const one of team.all) box().send(one, 'begin');
  const goOn = async (left: number): Promise<void> => {
    if (dying.isDead()) await startAgain(dice.pick([0, 10, 180]) * second);
    if (left === 0) return;
    trialSteps.happen(run);
    await rounds(dice.below(12));
    await goOn(left - 1);
  };
  await goOn(count);
  calmDown();
  // The last kill can come after the last look at that, and one that is dead hears nobody.
  if (dying.isDead()) await startAgain(0);
  // It lets go of what is held, and lifts each Stop.
  for (const one of team.all) box().send(one, 'the last');
  await trialSteps.comeToRest(run, longest);
  // Each Lead fails, all of their members report, and fluxd starts again before anybody is woken for it.
  for (const lead of team.members.get(team.boss) ?? []) box().send(lead, 'fail now');
  await rounds(60);
  for (const one of team.all.slice(3)) box().send(one, 'once more');
  await rounds(60);
  await startAgain(180 * second);
  await trialSteps.comeToRest(run, longest);
  // Once more without that, so nothing but the reports themselves can tell that a wake is due.
  for (const one of team.all.slice(3)) box().send(one, 'and again');
  await trialSteps.comeToRest(run, longest);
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
    wrong: [...isOut.map((one) => `${one} is not at rest`), ...trialRules({ entries, team, read })],
  };
};
