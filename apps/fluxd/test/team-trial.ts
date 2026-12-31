import { join } from 'node:path';

import { random } from '../src/log/test/random.ts';
import { entriesIn } from './entries-in.ts';
import { mortalTeam } from './mortal-team.ts';
import { rounds } from './rounds.ts';
import type { RunningBox } from './start-box.ts';
import { trialEnding } from './trial-ending.ts';
import { trialRules } from './trial-rules.ts';
import { trialSteps } from './trial-steps.ts';
import type { TeamSize } from './trial-team.ts';

const second = 1000;

export interface TeamTrial {
  // What was done to the team, one after the other.
  readonly steps: readonly string[];
  // What went against the rules, and who did not come to rest.
  readonly wrong: readonly string[];
  // How often fluxd was killed, and how many wakes were given.
  readonly kills: number;
  readonly wakes: number;
  // What it did before the calm ending: made-up hours, turns, wakes, and in how many looks most of the team
  // could not work.
  readonly work: {
    readonly hours: number;
    readonly turns: number;
    readonly wakes: number;
    readonly stood: number;
  };
}

const wakesOf = (box: RunningBox) =>
  box.bodies('queue').filter(({ what, status }) => what === 'wake' && status === 'given');

// A team that works for so many steps while anything happens, and then in peace until all is told.
//
// Not in it yet: a computer that sleeps, pull requests, sessions that are settled, closed or deleted, a second
// account, and orders that are only to be known, clear the context, are withdrawn or go to several. So nothing
// here says that a wait for a pull request ends, that a wake comes only every 5 minutes after many in an hour,
// who a message says it is from, what a manager reads after its context was cleared beyond its reports, why
// somebody stands still, or when the phone rings.
export const teamTrial = async (
  folder: string,
  seed: number,
  count: number,
  size: TeamSize,
): Promise<TeamTrial> => {
  const dice = random(seed);
  const { run, read, reported, texts, lost, kills, calmDown, close } = mortalTeam(
    dice,
    folder,
    size,
  );
  const { team, box, dying, steps, startAgain } = run;
  trialEnding.sendAll(run, team.all, 'begin');
  const begun = run.now();
  const goOn = async (left: number): Promise<void> => {
    if (dying.isDead()) await startAgain(dice.pick([0, 10, 180]) * second);
    if (left === 0) return;
    await trialSteps.happen(run);
    await rounds(dice.below(12));
    looks += 1;
    if (trialSteps.isStanding(run)) stood += 1;
    await goOn(left - 1);
  };
  let [looks, stood] = [0, 0];
  await goOn(count);
  const [turnsBefore, wakesBefore] = [box().bodies('turn.ended').length, wakesOf(box()).length];
  const [hours, share] = [(run.now() - begun) / 3_600_000, looks === 0 ? 0 : stood / looks];
  calmDown();
  await trialEnding.inPeace(run);
  const entries = entriesIn(join(folder, 'log.db'));
  const isOut = team.all.filter((one) => !trialSteps.isAtRest(run, one));
  const wakes = wakesOf(box());
  await close();
  return {
    steps,
    kills: kills(),
    wakes: wakes.length,
    work: { hours, turns: turnsBefore, wakes: wakesBefore, stood: share },
    wrong: [
      ...run.wrong,
      ...run.troubles,
      ...isOut.map((one) => `${one} is not at rest`),
      ...trialRules({ entries, team, read, reported, texts, lost }),
    ],
  };
};
