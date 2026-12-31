import type { LogStore } from '../log/log-store.ts';

export interface Waiting {
  // The sessions that something runs in.
  readonly runs: () => readonly string[];
  readonly store: Pick<LogStore, 'watch'>;
  readonly now: () => number;
  // Whether it is not to wait any longer.
  readonly isOver: () => boolean;
  // Is told at first, and whenever it is others that it waits for.
  readonly tell: (sessions: readonly string[], until: number) => void;
}

const second = 1000;
// A turn may never end, or somebody may be asked something in it that nobody answers (ADR 0048).
const longest = 10 * 60 * second;

// Resolves once nothing runs, or ten minutes later. Nothing is told if nothing runs at first.
export const waitForTurns = ({ runs, store, now, isOver, tell }: Waiting): Promise<void> => {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const until = now() + longest;
  let told = '';
  const look = (): boolean => {
    const sessions = runs();
    if (sessions.length === 0 || now() >= until || isOver()) return true;
    const text = sessions.join(' ');
    if (text !== told) tell(sessions, until);
    told = text;
    return false;
  };
  if (look()) return Promise.resolve();
  const end = (): void => {
    unwatch();
    clearInterval(clock);
  };
  const again = (): void => {
    try {
      if (!look()) return;
      end();
      resolve();
    } catch (error) {
      end();
      reject(error);
    }
  };
  let isDue = false;
  // Later, as whoever wrote is in the middle of a step. Not as a microtask: what is told here is written too,
  // and a fault in that would then keep everything else from running, for ever.
  const unwatch = store.watch(() => {
    if (isDue) return;
    isDue = true;
    setImmediate(() => {
      isDue = false;
      again();
    });
  });
  // The clock of the wall counts, so that a computer that slept does not wait anew.
  const clock = setInterval(again, second);
  return promise;
};
