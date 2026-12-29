import { KeepError } from './keep-error.ts';
import { makeKey } from './make-key.ts';
import type { Trial } from './shelf.ts';

// Why this browser could not keep a new key, if it could not. The key it is tried with is dropped.
export const whyNotKept = async (trial: Trial): Promise<KeepError | undefined> => {
  try {
    await makeKey(trial);
    return undefined;
  } catch (error) {
    return error instanceof KeepError ? error : undefined;
  }
};
