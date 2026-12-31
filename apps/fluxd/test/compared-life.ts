import { BOX } from './box-log.ts';
import { sameWakes } from './same-wakes.ts';
import type { TrialLife } from './trial-life.ts';

// The same fluxd, with what it keeps of each manager set beside a full look after each write. Where they differ
// is among what went wrong in it.
export const comparedLife = ({ box, beat, close }: TrialLife, now: () => number): TrialLife => {
  const { store: log, attachments } = box;
  const same = sameWakes({ log, attachments, box: BOX, now });
  return {
    box,
    beat: () => {
      const isWoken = beat();
      if (isWoken) same.started();
      else same.beat();
      return isWoken;
    },
    close: async () => {
      const troubles = await close();
      same.end();
      return [...troubles, ...same.differs];
    },
  };
};
