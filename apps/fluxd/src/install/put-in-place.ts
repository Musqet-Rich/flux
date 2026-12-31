import { join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { StartError } from '../start-error.ts';
import type { ToPlaceProgram } from './to-place.ts';
import type { Installed } from './what-is-installed.ts';
import { placeProgram } from './place-program.ts';
import { runHere } from './run-here.ts';

// By the fluxd that was just checked, as none is installed yet.
const setAside = (loaded: string, env: NodeJS.ProcessEnv): void => {
  if (runHere(process.execPath, [join(loaded, 'fluxd.mjs'), 'data', 'aside'], env)) return;
  throw new StartError('The box was not set aside. Nothing was installed.');
};

export interface ToPutInPlace extends ToPlaceProgram {
  readonly env: NodeJS.ProcessEnv;
  // The box that is there goes first.
  readonly isAside: boolean;
}

// Gives what somebody else has installed meanwhile, if so. Throws a StartError if it cannot be done.
export const putInPlace = async (order: ToPutInPlace): Promise<Installed | undefined> => {
  try {
    return await placeProgram(order, () => {
      // Only now, as no box is moved for an installation that cannot be done.
      if (order.isAside) setAside(order.loaded, order.env);
    });
  } catch (error) {
    const code = errorCode(error);
    if (code === undefined) throw error;
    throw new StartError(
      `The disk did not take fluxd (${code}), so ${order.isMend ? 'what was in force stays so' : 'it is not installed'}. Once that is mended, type the same line again, and it goes on from there.`,
    );
  }
};
