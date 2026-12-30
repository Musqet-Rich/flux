import type { FrameError, Requests } from '@flux/protocol';
import { searchText } from '@flux/protocol';
import { setImmediate as round } from 'node:timers/promises';

import { refusal as no } from '../answers/refusal.ts';
import { findMessages } from './find-messages.ts';
import type { KeeperOptions } from './index-keeper.ts';
import { IndexKeeper } from './index-keeper.ts';
import { OvertakenError } from './overtaken-error.ts';

type Answer = Requests['search']['result'];

export interface Search {
  // For one app: its next question ends the one before.
  asker: () => (text: string) => Promise<Answer | { error: FrameError }>;
  // Resolves once no word of this session is in the index. For whoever erases it, before it is gone from
  // the log. Everything else goes on meanwhile. Stops once it may not go any more, as fluxd ends or the
  // session was brought back. Rejects if there are words left that cannot be taken out.
  forget: (session: string, mayGo: () => boolean) => Promise<void>;
  close: () => void;
}

// Milliseconds in one go.
const atOnce = 5;

// Lets everything else go on whenever this has taken a while.
const inTurns = (isOver: () => boolean): (() => Promise<void>) => {
  let begun = performance.now();
  return async () => {
    if (performance.now() - begun >= atOnce) {
      await round();
      begun = performance.now();
    }
    if (isOver()) throw new OvertakenError();
  };
};

// Of about 16 KB of text each. Enough for what was said a moment ago. A whole log that came from
// another box may take minutes, and nobody waits for that.
const mostSteps = 50;

// Says whether the index has all of the log now.
const catchUp = async (
  keeper: IndexKeeper,
  turn: () => Promise<void>,
  left = mostSteps,
): Promise<boolean> => {
  await turn();
  if (!keeper.catchUp()) return keeper.isWhole;
  return left > 1 && catchUp(keeper, turn, left - 1);
};

const answer = async (
  { keeper, store }: { keeper: IndexKeeper; store: KeeperOptions['store'] },
  words: readonly string[],
  turn: () => Promise<void>,
): Promise<Answer | { error: FrameError }> => {
  const isAll = await catchUp(keeper, turn);
  const { index } = keeper;
  if (index === undefined) return no('failed', 'this box cannot search at the moment');
  try {
    const { hits, isMore } = await findMessages({ index, store }, words, turn);
    return {
      hits,
      ...(!(isAll && keeper.isWhole) && { unfinished: true }),
      ...(isMore && { more: true }),
    };
  } catch (error) {
    if (error instanceof OvertakenError) throw error;
    // It was made again meanwhile, or is to be now.
    if (keeper.index === index) keeper.damaged(error);
    return { hits: [], unfinished: true };
  }
};

const forget = async (
  keeper: IndexKeeper,
  session: string,
  mayGo: () => boolean,
): Promise<void> => {
  await round();
  if (!keeper.forget(session)) return;
  if (mayGo()) await forget(keeper, session, mayGo);
  // Nobody can tell which of its words are gone already.
  else keeper.startAnew();
};

// Finds messages and titles by their words (1-log, 2.4).
export const openSearch = (options: KeeperOptions): Search => {
  const keeper = new IndexKeeper(options);
  let isClosed = false;
  return {
    asker: () => {
      let last = 0;
      return async (text) => {
        last += 1;
        const mine = last;
        // The next question may be here already.
        await round();
        try {
          const turn = inTurns(() => isClosed || mine !== last);
          await turn();
          const words = searchText.words(text);
          return words.length === 0
            ? { hits: [] }
            : await answer({ keeper, store: options.store }, words, turn);
        } catch (error) {
          if (!(error instanceof OvertakenError)) throw error;
          return no('overtaken', 'the same app has asked for something else since');
        }
      };
    },
    forget: async (session, mayGo) => {
      if (mayGo()) await forget(keeper, session, mayGo);
    },
    close: () => {
      isClosed = true;
      keeper.close();
    },
  };
};
