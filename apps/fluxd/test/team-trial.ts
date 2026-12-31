import { join } from 'node:path';

import { random } from '../src/log/test/random.ts';
import { entriesIn } from './entries-in.ts';
import { type MortalTeam, mortalTeam } from './mortal-team.ts';
import { rounds } from './rounds.ts';
import { trialEnding } from './trial-ending.ts';
import { trialCounts } from './trial-counts.ts';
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
  // What became of each kind of step.
  readonly counts: ReturnType<typeof trialCounts>;
  // What it did before the calm ending: made-up hours, turns, wakes, and in how many looks most of the team
  // could not work.
  readonly work: {
    readonly hours: number;
    readonly turns: number;
    readonly wakes: number;
    readonly stood: number;
  };
}

const wakesOf = ({ box }: MortalTeam['run']) =>
  box()
    .bodies('queue')
    .filter(({ what, status }) => what === 'wake' && status === 'given');

// A team that works for so many steps while anything happens, and then in peace until all is told.
//
// Not in it: a real agent, GitHub or push service, more than one box, a disk that is full, files that go with a
// message, worktrees, and what fluxd costs over time. Nor does its operator ever press "Send now", or edit or
// remove a message that waits. And nothing asks that the phone rings about a manager that gets nothing.
export const teamTrial = async (
  folder: string,
  seed: number,
  count: number,
  size: TeamSize,
): Promise<TeamTrial> => {
  const dice = random(seed);
  const { run, kills, counts, calmDown, close, ...known } = mortalTeam(dice, folder, size);
  const { team, box, dying, steps, startAgain } = run;
  trialEnding.sendAll(run, team.all, 'begin');
  const begun = run.now();
  const goOn = async (left: number): Promise<void> => {
    if (dying.isDead()) {
      run.count('a kill', { accepted: 1, worked: 1 });
      await startAgain(dice.pick([0, 10, 180]) * second);
    }
    if (left === 0) return;
    await trialSteps.happen(run);
    await rounds(dice.below(12));
    looks += 1;
    if (trialSteps.isStanding(run)) stood += 1;
    await goOn(left - 1);
  };
  let [looks, stood] = [0, 0];
  await goOn(count);
  const [turnsBefore, wakesBefore] = [box().bodies('turn.ended').length, wakesOf(run).length];
  const [hours, share] = [(run.now() - begun) / 3_600_000, looks === 0 ? 0 : stood / looks];
  const first = entriesIn(join(folder, 'log.db')).length;
  calmDown();
  await trialEnding.inPeace(run);
  const { asleep } = run;
  const tried = { ...known, asleep, entries: entriesIn(join(folder, 'log.db')), team };
  const isOut = team.all.filter((one) => !trialSteps.isAtRest(run, one));
  const wakes = wakesOf(run);
  await close();
  return {
    steps,
    kills: kills(),
    wakes: wakes.length,
    counts: trialCounts(tried, first, counts),
    work: { hours, turns: turnsBefore, wakes: wakesBefore, stood: share },
    wrong: [
      ...run.wrong,
      ...run.troubles,
      ...isOut.map((one) => `${one} is not at rest`),
      ...trialRules(tried),
    ],
  };
};
