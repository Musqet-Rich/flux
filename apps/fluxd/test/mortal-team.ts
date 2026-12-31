import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import type { Random } from '../src/log/test/random.ts';
import { dyingStore } from './dying-store.ts';
import { oddStart } from './odd-start.ts';
import { teamNow } from './team-now.ts';
import { trialClock } from './trial-clock.ts';
import type { TrialRun } from './trial-steps.ts';
import { trialScript, trialTeam } from './trial-team.ts';
import { watchedBox } from './watched-box.ts';
import { whatItRead } from './what-it-read.ts';

export interface MortalTeam {
  readonly run: TrialRun;
  // The ids of what the agents read and kept.
  readonly read: readonly string[];
  // Of each message all that its agent got, by its id.
  readonly texts: ReadonlyMap<string, string>;
  readonly kills: () => number;
  // The next fluxd, in the same folder, so long after the last one.
  readonly startAgain: (after: number) => Promise<void>;
  // Everybody does as asked from now on, and nothing is killed.
  readonly calmDown: () => void;
  readonly close: () => Promise<void>;
}

// A box in this folder with a team on it, whose time stands still and whose fluxd can be killed.
export const mortalTeam = (dice: Random, folder: string): MortalTeam => {
  const [dying, read, steps] = [dyingStore(), [] as string[], [] as string[]];
  const texts = new Map<string, string>();
  let [isCalm, kills] = [false, 0];
  const { now, add, runOut, isOut } = trialClock();
  const script = trialScript({
    dice,
    now,
    isCalm: () => isCalm,
    isOut,
    managers: () => teamNow(box.store, team),
    texts,
    sessionOf: (id) => box.store.values('queue').find(({ body }) => body.id === id)?.session ?? '',
  });
  const agent = whatItRead(
    oddStart(scriptedAgent(script), dice, () => isCalm),
    read,
  );
  const options = { now, around: dying.around };
  let box = watchedBox(agent, folder, options);
  const team = trialTeam(box.store);
  const pass = (passed: number): void => {
    add(passed);
    box.sessions.retry();
  };
  const close = async (): Promise<void> => {
    await box.sessions.close();
    box.store.close();
  };
  return {
    close,
    run: { dice, team, dying, pass, steps, runOut, box: () => box },
    read,
    texts,
    kills: () => kills,
    startAgain: async (after) => {
      kills += 1;
      steps.push(`it starts again after ${String(after / 1000)} s`);
      await close();
      add(after);
      box = watchedBox(agent, folder, options);
      box.sessions.look();
    },
    calmDown: () => {
      isCalm = true;
      dying.spare();
    },
  };
};
