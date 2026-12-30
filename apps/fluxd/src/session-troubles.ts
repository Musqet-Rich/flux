import type { LogStore } from './log/log-store.ts';
import { troubleSentence } from './trouble-sentence.ts';

export interface SessionTroubles {
  say: (error: unknown) => void;
  // The same log, which notices that something was written.
  log: LogStore;
  // Does a step. What was said can be said again once one has written something without trouble.
  during: (step: () => void) => void;
}

// Every new entry has the sessions look again, so each trouble is said once until a step has gone
// well.
export const sessionTroubles = (
  store: LogStore,
  warn: (sentence: string) => void,
): SessionTroubles => {
  const said = new Set<string>();
  let isWell = false;
  let hasTrouble = false;
  const say = (error: unknown): void => {
    hasTrouble = true;
    isWell = false;
    const sentence = troubleSentence(error);
    if (!said.has(sentence)) warn(sentence);
    said.add(sentence);
  };
  return {
    say,
    log: {
      ...store,
      append: (drafts) => {
        const written = store.append(drafts);
        isWell = true;
        return written;
      },
    },
    during: (step) => {
      hasTrouble = false;
      try {
        step();
      } catch (error) {
        say(error);
      }
      if (isWell && !hasTrouble) said.clear();
    },
  };
};
