import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { MathsNode } from './maths-node.ts';

type Make = (tex: string, isBlock: boolean) => MathsNode | undefined;

export interface MathsShelf {
  // Whether formulas can be made yet.
  isReady: Watched<boolean>;
  // Gets what makes them, if it is not there. If it could not be had, once more for the next formula, but
  // one at a time and with a pause between.
  prepare: () => void;
  // The formula, or nothing if it has to be shown as it was written.
  take: Make;
}

// More than one message can have: a formula costs 13 of its 20,000 at least (`read-limits.ts`).
const most = 2000;
const pause = 3000;

// Makes each formula once and keeps it, as a reply that is being written is drawn again with each piece.
// `load` is given what has to be behind the address: a browser asks for none again that it once could not have.
export const mathsShelf = (load: (again: string) => Promise<{ makeMaths: Make }>): MathsShelf => {
  const isReady = watched(false);
  const made = new Map<string, MathsNode | undefined>();
  let make: Make | undefined;
  let tries = 0;
  // While it is asked for, and for a pause after that failed.
  let isBusy = false;
  let isWanted = false;
  const get = async (): Promise<void> => {
    isBusy = true;
    isWanted = false;
    const again = tries === 0 ? '' : `?again=${String(tries)}`;
    tries += 1;
    try {
      make = (await load(again)).makeMaths;
      isReady.set(true);
    } catch {
      // No connection, or a newer app has taken the place of this one. The text of the formula stands.
      setTimeout(() => {
        isBusy = false;
        if (isWanted) void get();
      }, pause);
    }
  };
  return {
    isReady,
    prepare: () => {
      isWanted = true;
      if (!isBusy) void get();
    },
    take: (tex, isBlock) => {
      if (make === undefined) return make;
      const key = `${isBlock ? 'block' : 'line'} ${tex}`;
      const isMade = made.has(key);
      const one = isMade ? made.get(key) : make(tex, isBlock);
      // The one used last goes to the end.
      made.delete(key);
      made.set(key, one);
      const [oldest] = made.keys();
      if (made.size > most && oldest !== undefined) made.delete(oldest);
      return one;
    },
  };
};
