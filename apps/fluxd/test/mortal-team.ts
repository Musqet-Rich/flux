import type { Random } from '../src/log/test/random.ts';
import { trialAgent } from './trial-agent.ts';
import { trialBox } from './trial-box.ts';
import { teamNow } from './team-now.ts';
import { trialClock } from './trial-clock.ts';
import { trialMoods } from './trial-moods.ts';
import type { TrialRun } from './trial-run.ts';
import { type TeamSize, trialScript, trialTeam } from './trial-team.ts';
import type { Reported } from './what-it-reported.ts';

export interface MortalTeam {
  readonly run: TrialRun;
  // The ids of what the agents read and kept.
  readonly read: readonly string[];
  // What they reported of the turns that they finished, by the ids of what they read in them.
  readonly reported: Reported;
  // Of each message all that its agent got, by its id.
  readonly texts: ReadonlyMap<string, string>;
  // The work that went with a process.
  readonly lost: ReadonlySet<string>;
  readonly kills: () => number;
  // Everybody does as asked from now on, and nothing is killed.
  readonly calmDown: () => void;
  readonly close: () => Promise<void>;
}

// A box in this folder with a team on it, whose time stands still and whose fluxd can be killed.
export const mortalTeam = (dice: Random, folder: string, size: TeamSize): MortalTeam => {
  const [read, steps, texts] = [[] as string[], [] as string[], new Map<string, string>()];
  let [isCalm, kills] = [false, 0];
  const [clock, moods, reported] = [trialClock(), trialMoods(), new Map() as Reported];
  const sessionOf = (id: string): string =>
    box
      .box()
      .store.values('queue')
      .find(({ body }) => body.id === id)?.session ?? '';
  const script = trialScript({
    ...clock,
    ...moods,
    dice,
    texts,
    sessionOf,
    isCalm: () => isCalm,
    managers: () => teamNow(box.box().store, team),
  });
  const { agent, lost, ...tricks } = trialAgent({
    script,
    dice,
    read,
    reported,
    sessionOf,
    isCalm: () => isCalm,
  });
  const box = trialBox(agent, folder, clock, size.isCompared);
  const team = trialTeam(box.box().store, size);
  const startAgain = async (after: number): Promise<void> => {
    kills += 1;
    steps.push(`it starts again after ${String(after / 1000)} s`);
    await box.startAgain(after);
  };
  return {
    close: box.close,
    run: { ...clock, ...moods, ...tricks, ...box, wrong: [], dice, team, steps, startAgain },
    read,
    reported,
    texts,
    lost,
    kills: () => kills,
    calmDown: () => {
      isCalm = true;
      moods.giveIn();
      box.dying.spare();
    },
  };
};
