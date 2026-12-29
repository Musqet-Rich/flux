import { indexedShelf } from './indexed-shelf.ts';
import { indexedTrial } from './indexed-trial.ts';
import type { Shelf, Trial } from './shelf.ts';

// Where the key is kept, and how to try whether this browser can.
export const browserStorage = (
  factory: IDBFactory | undefined,
): { shelf: Shelf; trial: Trial } => ({
  shelf: indexedShelf(factory),
  trial: indexedTrial(factory),
});
