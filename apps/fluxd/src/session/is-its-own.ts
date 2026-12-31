import type { LogStore } from '../log/log-store.ts';

type Ended = ReturnType<LogStore['turns']>[number];

// Whether the agent opened this turn by itself, as when some of its work was over. That is no word of
// anybody: an agent that has such turns between can die at rest for ever just as well.
export const isItsOwn = ({ body: { how, read } }: Ended): boolean =>
  how === 'finished' && read.length === 0;
