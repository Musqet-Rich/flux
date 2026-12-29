import { setImmediate as pause } from 'node:timers/promises';

import type { LogStore } from '../log/log-store.ts';
import type { Details } from './details.ts';
import { unwantedDetails } from './unwanted-details.ts';

export interface CleanDetails {
  details: Details;
  store: LogStore;
  now: () => number;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

// Oftener than daily, as a laptop that sleeps does not count the time.
const between = 6 * 60 * 60 * 1000;

// Deletes details that nobody needs any more (1-log, 3.7), at the start and every few hours. Gives
// what ends it.
export const cleanDetails = ({
  details,
  store,
  now,
  warn,
}: CleanDetails): (() => Promise<void>) => {
  let isOver = false;
  let running: Promise<void> | undefined;
  // Everything else goes on between two steps.
  const all = async (step: () => boolean): Promise<void> => {
    await pause();
    if (!isOver && step()) await all(step);
  };
  const clean = async (): Promise<void> => {
    await pause();
    if (isOver) return;
    const unwanted = unwantedDetails(details.sessions(), { store, now });
    await all(() => {
      const [session] = unwanted;
      if (session === undefined) return details.shrinkSome();
      if (!details.forgetSome(session)) unwanted.shift();
      return true;
    });
  };
  const start = (): void => {
    running ??= clean()
      .catch(() => {
        // Of the log, such as a full disk. Nothing of the error, which may name what is in it.
        warn('old details of tool calls were not deleted. It is tried again in some hours.');
      })
      .finally(() => {
        running = undefined;
      });
  };
  start();
  const clock = setInterval(start, between);
  return async () => {
    isOver = true;
    clearInterval(clock);
    await running;
  };
};
