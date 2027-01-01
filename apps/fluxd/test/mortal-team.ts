import type { Random } from '../src/log/test/random.ts';
import { trialAgent } from './trial-agent.ts';
import { trialBox, type TrialBox } from './trial-box.ts';
import { teamNow } from './team-now.ts';
import { trialClock } from './trial-clock.ts';
import { trialCount, type TrialCounts } from './trial-count.ts';
import { trialKnown, type TrialKnown } from './trial-known.ts';
import { trialMoods } from './trial-moods.ts';
import type { TrialRun } from './trial-run.ts';
import { type Acting, type TeamSize, trialScript, trialTeam } from './trial-team.ts';

export interface MortalTeam extends TrialKnown {
  readonly run: TrialRun;
  // The work that went with a process.
  readonly lost: ReadonlySet<string>;
  // How GitHub ever showed each pull request.
  readonly said: TrialBox['said'];
  readonly rings: TrialBox['rings'];
  readonly kills: () => number;
  // Of what neither the log nor an agent knows, how it went.
  readonly counts: TrialCounts;
  // Everybody does as asked from now on, and nothing is killed.
  readonly calmDown: () => void;
  readonly close: () => Promise<void>;
}

interface StartsNext {
  readonly steps: string[];
  readonly known: TrialKnown;
  readonly clock: ReturnType<typeof trialClock>;
  readonly box: TrialBox;
}

// Whose queue has this one.
const whoseItem = ({ store }: ReturnType<TrialBox['box']>, id: string): string =>
  store.values('queue').find(({ body }) => body.id === id)?.session ?? '';

// The next fluxd, so long after the last one.
const startsNext =
  ({ steps, known, clock, box }: StartsNext): TrialRun['startNext'] =>
  async (after) => {
    steps.push(`it starts again after ${String(after / 1000)} s`);
    const from = clock.now();
    await box.startAgain(after);
    known.gone.push({ from, to: from + after });
    known.restarts.push(clock.now());
  };

// A box in this folder with a team on it, whose time stands still and whose fluxd can be killed.
export const mortalTeam = (dice: Random, folder: string, size: TeamSize): MortalTeam => {
  const clock = trialClock();
  const [moods, known] = [trialMoods(clock.now), trialKnown()];
  const { counts, count } = trialCount.counter();
  const steps: string[] = [];
  let [calm, kills] = [false, 0];
  const isCalm = (): boolean => calm;
  const sessionOf = (id: string): string => whoseItem(box.box(), id);
  const managers: Acting['managers'] = () => teamNow(box.box().store, team);
  const script = trialScript({ ...moods, ...known, dice, sessionOf, isCalm, managers });
  const { agent, lost, ...tricks } = trialAgent({ ...known, script, dice, sessionOf, isCalm });
  const box = trialBox(agent, folder, clock, { dice, isCalm, isCompared: size.isCompared });
  const team = trialTeam(box.box().store, size, moods.own);
  const startNext = startsNext({ steps, known, clock, box });
  const startAgain = (after: number): Promise<void> => {
    kills += 1;
    return startNext(after);
  };
  return {
    ...known,
    close: box.close,
    run: {
      ...known,
      ...clock,
      ...moods,
      ...tricks,
      ...box,
      count,
      wrong: [],
      dice,
      team,
      steps,
      startAgain,
      startNext,
      isUpdated: size.isUpdated === true,
    },
    counts,
    lost,
    said: box.said,
    rings: box.rings,
    kills: () => kills,
    calmDown: () => {
      calm = true;
      moods.giveIn();
      box.dying.spare();
    },
  };
};
