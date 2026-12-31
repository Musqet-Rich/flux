import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import type { Random } from '../src/log/test/random.ts';
import { dyingStore } from './dying-store.ts';
import { lookAlways } from './look-always.ts';
import { oddStart } from './odd-start.ts';
import { startBox } from './start-box.ts';
import { teamNow } from './team-now.ts';
import type { TrialRun } from './trial-steps.ts';
import { trialScript, trialTeam } from './trial-team.ts';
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

const watched: typeof startBox = (...asked) => {
  const box = startBox(...asked);
  lookAlways(box);
  return box;
};

// A box in this folder with a team on it, whose time stands still and whose fluxd can be killed.
export const mortalTeam = (dice: Random, folder: string): MortalTeam => {
  const [dying, read, steps] = [dyingStore(), [] as string[], [] as string[]];
  const texts = new Map<string, string>();
  let [time, isCalm, kills] = [1_800_000_000_000, false, 0];
  const now = (): number => time;
  const script = trialScript({
    dice,
    now,
    isCalm: () => isCalm,
    managers: () => teamNow(box.store, team),
    texts,
    sessionOf: (id) => box.store.values('queue').find(({ body }) => body.id === id)?.session ?? '',
  });
  const agent = whatItRead(
    oddStart(scriptedAgent(script), dice, () => isCalm),
    read,
  );
  const options = { now, around: dying.around };
  let box = watched(agent, folder, options);
  const team = trialTeam(box.store);
  const pass = (passed: number): void => {
    time += passed;
    box.sessions.retry();
  };
  const close = async (): Promise<void> => {
    await box.sessions.close();
    box.store.close();
  };
  return {
    close,
    run: { dice, team, dying, pass, steps, box: () => box },
    read,
    texts,
    kills: () => kills,
    startAgain: async (after) => {
      kills += 1;
      steps.push(`it starts again after ${String(after / 1000)} s`);
      await close();
      time += after;
      box = watched(agent, folder, options);
      box.sessions.look();
    },
    calmDown: () => {
      isCalm = true;
      dying.spare();
    },
  };
};
