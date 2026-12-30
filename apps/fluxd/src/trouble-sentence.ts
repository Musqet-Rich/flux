import { NotErasedError } from './commands/not-erased-error.ts';
import { DiskFullError } from './log/disk-full-error.ts';
import { WordsLeftError } from './search/words-left-error.ts';

const notErased = ({ cause }: NotErasedError): string => {
  const session = 'a session that was deleted 7 days ago could not be erased from this box yet';
  const again = 'It is tried again every hour.';
  if (!(cause instanceof WordsLeftError)) return `${session}. ${again}`;
  return `${session}: its words could not be taken out of the search index. ${again}`;
};

// What the operator is told when a step of a session went wrong. Never what the error says, as that can
// have in it what is in the log.
export const troubleSentence = (error: unknown): string => {
  if (error instanceof DiskFullError) {
    return 'the disk is full. What the sessions of this box do next waits until there is room.';
  }
  return error instanceof NotErasedError
    ? notErased(error)
    : 'a step of a session went wrong and was not done. It is tried again within a minute.';
};
