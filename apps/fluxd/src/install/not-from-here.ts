import { StartError } from '../start-error.ts';

// For what stands where an installation would put something of its own.
export const notFromHere = (path: string): StartError =>
  new StartError(
    `${path} is there already and is not from this installer. Nothing was changed. Look at it, and move it away if nobody needs it.`,
  );
