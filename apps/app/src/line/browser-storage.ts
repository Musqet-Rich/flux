import { clearTrials } from './clear-trials.ts';
import { indexedShelf } from './indexed-shelf.ts';
import { indexedTrial } from './indexed-trial.ts';
import type { Shelf, Trial } from './shelf.ts';

// Where the key is kept, how to try whether this browser can, and how to clear what tries have left.
export const browserStorage = (
  factory: IDBFactory | undefined,
): { shelf: Shelf; trial: Trial; clear: () => Promise<void> } => ({
  shelf: indexedShelf(factory),
  trial: indexedTrial(factory),
  clear: () => clearTrials(factory),
});
