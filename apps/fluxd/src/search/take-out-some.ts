import type { LogStore } from '../log/log-store.ts';
import type { SearchIndex } from './search-index.ts';

// Texts in one go.
const atOnce = 20;

// Takes some of what was said in a session out of the index, and in the end leaves the session out of
// it. Says whether there may be more, or nothing if a text is gone from the log: the index can only
// take out what it is told.
export const takeOutSome = (
  store: Pick<LogStore, 'saidAt'>,
  index: SearchIndex,
  session: string,
): boolean | undefined => {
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
