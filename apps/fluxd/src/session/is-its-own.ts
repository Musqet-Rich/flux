import type { LogStore } from '../log/log-store.ts';
import { onlyWarned } from './only-warned.ts';

type Ended = ReturnType<LogStore['turns']>[number];

// Whether the agent opened this turn by itself, as when some of its work was over, or for the warning of an
// update. That is no word of anybody: an agent that has such turns between can die at rest for ever just as
// well.
export const isItsOwn = (
  store: Pick<LogStore, 'queueItem'>,
  session: string,
  { body: { how, read } }: Ended,
): boolean => how === 'finished' && onlyWarned(store, session, read);
