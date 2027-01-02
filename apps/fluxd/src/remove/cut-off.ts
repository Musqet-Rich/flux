import { errorCode } from '../error-code.ts';
import { StartError } from '../start-error.ts';
import type { ReadyToRemove } from './look-before-remove.ts';
import type { ToRemove } from './to-remove.ts';
import { typeAgain } from './type-again.ts';
import { visible } from './visible.ts';

const whereOf = (error: unknown): string =>
  error instanceof Error && 'path' in error ? visible(String(error.path)) : 'something';

// What the system said against a step, as what to tell the person. Any other error as it is.
export const cutOff = (at: ToRemove, { places, data }: ReadyToRemove, error: unknown): unknown => {
  const code = errorCode(error);
  if (code === undefined) return error;
  return new StartError(
    `${whereOf(error)} could not be changed or deleted (${code}). Once that is mended, type: ${typeAgain(at, data)}\nIf there is no fluxd any more to type it to, install it once more, which goes on with what is in ${visible(places.program)}, and then type that.`,
  );
};
