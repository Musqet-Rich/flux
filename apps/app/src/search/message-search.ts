import type { Requests } from '@flux/protocol';
import { searchText } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

type Answer = Requests['search']['result'];

export interface Found extends Answer {
  // `none`: nothing is asked. `asking`: what is here is still that of the words before.
  state: 'none' | 'asking' | 'here' | 'failed';
  // Why it failed.
  code?: string | undefined;
}

export interface MessageSearch extends Watched<Found> {
  // Looks for the words that are typed by now.
  look: (typed: string) => void;
  close: () => void;
}

// A moment after the last letter, so that not every one is a question.
const pause = 120;
// While the box still reads older messages, what it has found by then is asked for so often.
const betweenLooks = 3000;

const nothing: Found = { state: 'none', hits: [] };

// What a box finds in the chats, for as long as the search is open. Only the answer to the last
// question counts, and nothing of either is kept.
export const messageSearch = (connection: Pick<Connection, 'ask'>): MessageSearch => {
  const found = watched(nothing);
  let asked = '';
  // Of the question that counts.
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const ask = async (text: string): Promise<void> => {
    last += 1;
    const mine = last;
    try {
      const answer = await connection.ask('search', { text });
      if (mine !== last) return;
      found.set({ state: 'here', ...answer });
      if (answer.unfinished === true) askIn(betweenLooks, text);
    } catch (error) {
      if (mine !== last) return;
      const code = error instanceof AskError ? error.code : undefined;
      found.set({ state: 'failed', code, hits: [] });
    }
  };
  const askIn = (wait: number, text: string): void => {
    timer = setTimeout(() => {
      void ask(text);
    }, wait);
  };
  const stop = (): void => {
    clearTimeout(timer);
    last += 1;
  };

  return {
    now: found.now,
    watch: found.watch,
    look: (typed) => {
      const text = searchText.words(typed).join(' ');
      if (text === asked) return;
      asked = text;
      stop();
      if (text === '') {
        found.set(nothing);
        return;
      }
      found.set({ ...found.now(), state: 'asking', code: undefined });
      askIn(pause, text);
    },
    close: stop,
  };
};
