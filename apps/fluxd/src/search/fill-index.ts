import type { Change } from '../log/facts.ts';
import type { LogStore } from '../log/log-store.ts';
import type { SearchIndex } from './search-index.ts';

type Log = Pick<LogStore, 'held' | 'last' | 'saidAfter' | 'saidAt'>;

// How far the index lags behind the log. Each `step` is short, and says whether there is more to do.
export interface Filling {
  // Something was written since.
  changed: (change: Change) => void;
  // `room` throws if nothing can be written now.
  step: (index: SearchIndex, room: () => void) => boolean;
}

// So often what was written is moved out of the side file.
const settleEvery = 16;

export const fillIndex = (store: Log): Filling => {
  const logs = new Set(Object.keys(store.held()));
  let mended: Change['mended'] = [];
  let steps = 0;
  const addMended = (index: SearchIndex): void => {
    for (const place of mended) {
      const one = store.saidAt(place);
      if (one) index.addLate(one);
    }
    mended = [];
  };
  return {
    changed: (change) => {
      for (const log of change.logs) logs.add(log);
      mended.push(...change.mended);
    },
    step: (index, room) => {
      if (mended.length > 0) {
        room();
        addMended(index);
        return true;
      }
      const [log] = logs;
      if (log === undefined) return false;
      const done = index.done(log);
      if (done >= store.last(log)) {
        logs.delete(log);
        return true;
      }
      room();
      index.add(log, store.saidAfter(log, done));
      steps += 1;
      if (steps % settleEvery === 0) index.settle();
      return true;
    },
  };
};
