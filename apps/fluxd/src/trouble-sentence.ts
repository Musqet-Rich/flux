import { NotErasedError } from './commands/not-erased-error.ts';
import { DiskFullError } from './log/disk-full-error.ts';

// What the operator is told when a step of a session went wrong. Never what the error says, as that can
// have in it what is in the log.
export const troubleSentence = (error: unknown): string => {
  if (error instanceof DiskFullError) {
    return 'the disk is full. What the sessions of this box do next waits until there is room.';
  }
  return error instanceof NotErasedError
    ? 'a session that was deleted 7 days ago could not be erased from this box yet. It is tried again every hour.'
    : 'a step of a session went wrong and was not done. It is tried again within a minute.';
};
