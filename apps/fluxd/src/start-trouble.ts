import { errorCode } from './error-code.ts';
import { DiskFullError } from './log/disk-full-error.ts';
import { ForeignFileError } from './log/foreign-file-error.ts';
import { NotStoredError } from './members/not-stored-error.ts';
import { StartError } from './start-error.ts';

// What to throw when the box could not be opened: with a message for the operator if something is
// wrong with the machine, and the error as it is if something is wrong with fluxd.
export const startTrouble = (error: unknown, folder: string): unknown => {
  if (error instanceof StartError) return error;
  const isPlain =
    error instanceof NotStoredError ||
    error instanceof DiskFullError ||
    error instanceof ForeignFileError;
  if (isPlain) return new StartError(error.message);
  const code = errorCode(error);
  return code === undefined
    ? error
    : new StartError(`the data folder ${folder} cannot be used: ${code}`);
};
