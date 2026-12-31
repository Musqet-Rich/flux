import type { LogStore } from '../log/log-store.ts';
import { notesOf } from '../notes/notes-of.ts';
import type { Notes } from '../notes/open-notes.ts';
import { directorsBefore } from './directors-before.ts';
import { notesWords } from './notes-words.ts';
import { ordersBefore } from './orders-before.ts';

export interface PapersAsked {
  readonly log: LogStore;
  readonly notes: Pick<Notes, 'path'>;
  readonly now: number;
  readonly session: string;
  readonly isDirector: boolean;
  // The agent knows nothing of its role yet, or nothing any more.
  readonly isAnew: boolean;
}

export interface Papers {
  // Whether there are none, and nobody before it whose work it takes over.
  readonly areNone: boolean;
  // The notes, of so many characters at most in all, and the orders that came to nothing.
  readonly words: (most: number) => readonly string[];
}

// What a manager that begins anew has to go on with, its own and that of the Director before it.
export const handoverPapers = (asked: PapersAsked): Papers => {
  const { log, notes, now, session, isDirector, isAnew } = asked;
  const formers = isDirector ? directorsBefore(log, session).takenOver : [];
  // The last of them is the one that noted something down in its time, if any did.
  const former = formers.findLast((one) => notesOf(log, one) !== undefined);
  const all = [isAnew ? session : undefined, former].flatMap((of) => {
    const text = of === undefined ? undefined : notesOf(log, of);
    return of === undefined || text === undefined ? [] : [{ of, text }];
  });
  return {
    areNone: formers.length === 0 && all.length === 0,
    words: (most) => [
      ...all.map(({ of, text }) =>
        notesWords({
          text,
          path: notes.path(of),
          isOwn: of === session,
          most: Math.floor(most / all.length),
        }),
      ),
      ...ordersBefore(log, formers, now),
    ],
  };
};
