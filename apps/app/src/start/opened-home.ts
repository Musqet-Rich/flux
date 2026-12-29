import { Home } from '../line/home.ts';
import { KeepError } from '../line/keep-error.ts';
import type { Shelf, Trial } from '../line/shelf.ts';
import { whyNotKept } from '../line/why-not-kept.ts';

export interface OpenedHome {
  // Missing if this browser was never paired, or if there is an error.
  home?: Home | undefined;
  error?: KeepError;
}

// What this browser is in the network, or why that cannot be told.
export const openedHome = async (
  { shelf, trial }: { shelf: Shelf; trial: Trial },
  hasLink: boolean,
): Promise<OpenedHome> => {
  try {
    return { home: await Home.open(shelf) };
  } catch (caught) {
    const error = caught instanceof KeepError ? caught : new KeepError('no_storage');
    if (error.code !== 'damaged' || hasLink) return { error };
    // "Pair this device again" is no help where the browser would lose the next key too.
    return { error: (await whyNotKept(trial)) ?? error };
  }
};
