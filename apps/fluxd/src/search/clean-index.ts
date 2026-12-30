import type { LogStore } from '../log/log-store.ts';
import type { SearchIndex } from './search-index.ts';

type Log = Pick<LogStore, 'toErase' | 'saidAt' | 'values'>;

// `anew`: the index has to be made again, as the text of something in it is gone from the log
// already, or a session came back after its words were taken out.
export type Cleaned = 'more' | 'done' | 'anew';

export interface Cleaning {
  // Each step is short. To be called until it says something else than `more`.
  step: (index: SearchIndex) => Cleaned;
}

// Texts in one go.
const atOnce = 20;

const isHere = (store: Log, session: string): boolean =>
  store.values('session.created', session).length > 0;

const isBack = (store: Log, index: SearchIndex, erased: ReadonlySet<string>): boolean => {
  const left = index.leftOut().filter((session) => !erased.has(session));
  const back = left.filter((session) => isHere(store, session));
  if (back.length > 0) return true;
  for (const session of left) index.isErased(session);
  return false;
};

// Whether there may be more of it in the index, or nothing if its text is gone.
const takeSome = (store: Log, index: SearchIndex, session: string): boolean | undefined => {
  const some = index.textsOf(session, atOnce);
  const texts = some.flatMap(({ id, log, seq }) => {
    const text = store.saidAt({ log, seq })?.text;
    return text === undefined ? [] : [{ id, text }];
  });
  if (texts.length < some.length) return undefined;
  if (some.length > 0) {
    index.takeOut(texts);
    return true;
  }
  index.leaveOut(session);
  return false;
};

// Another box may have erased it first, or the log is an older one than the index.
const isGone = (store: Log, index: SearchIndex, session: string): boolean => {
  if (isHere(store, session)) return false;
  const [one] = index.textsOf(session, 1);
  return one !== undefined && store.saidAt(one) === undefined;
};

// Takes the words of deleted sessions out of the index once the log is to erase them (1-log, 3.7).
export const cleanIndex = (store: Log): Cleaning => {
  const erased = new Set(store.toErase());
  let left: string[] | undefined;
  return {
    step: (index) => {
      if (left === undefined) {
        left = index.sessions();
        return isBack(store, index, erased) ? 'anew' : 'more';
      }
      const [session] = left;
      if (session === undefined) return index.shrinkSome() ? 'more' : 'done';
      if (erased.has(session)) {
        const isMore = takeSome(store, index, session);
        if (isMore === undefined) return 'anew';
        if (!isMore) left.shift();
        return 'more';
      }
      left.shift();
      return isGone(store, index, session) ? 'anew' : 'more';
    },
  };
};
