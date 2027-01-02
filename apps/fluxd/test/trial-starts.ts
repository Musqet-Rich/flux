import { saidUpdate } from '../src/update/said-update.ts';
import { BOX } from './box-log.ts';
import type { TrialBox } from './trial-box.ts';
import type { TrialClock } from './trial-clock.ts';
import { trialKilledUpdate } from './trial-killed-update.ts';
import type { TrialKnown } from './trial-known.ts';
import type { TrialRun } from './trial-run.ts';

interface Starts extends Pick<TrialRun, 'steps' | 'count' | 'wrong'> {
  readonly known: TrialKnown;
  readonly clock: Pick<TrialClock, 'now'>;
  readonly box: TrialBox;
}

// How the next fluxd starts, so long after the last one: that one ended by itself, or it was killed.
export const trialStarts = ({
  steps,
  count,
  wrong,
  known,
  clock,
  box,
}: Starts): Pick<TrialRun, 'startNext' | 'startAgain'> => {
  const said = () => saidUpdate.last(box.box().store, BOX);
  const startNext = async (after: number): Promise<void> => {
    steps.push(`it starts again after ${String(after / 1000)} s`);
    const from = clock.now();
    await box.startAgain(after);
    known.gone.push({ from, to: from + after });
    known.restarts.push(clock.now());
  };
  return {
    startNext,
    startAgain: async (after) => {
      const left = said();
      await startNext(after);
      const isWrong = trialKilledUpdate(left, said(), box.versions.inForce());
      if (isWrong === undefined) return;
      count('a kill during an update', {
        tried: 1,
        accepted: 1,
        worked: isWrong.length === 0 ? 1 : 0,
      });
      wrong.push(...isWrong);
    },
  };
};
