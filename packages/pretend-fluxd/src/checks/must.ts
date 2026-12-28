import { CheckFailed } from './check-failed.ts';

// Fails the check unless it is so. `what` says what was promised.
export const must: (isSo: boolean, what: string) => asserts isSo = (isSo, what) => {
  if (!isSo) throw new CheckFailed(what);
};
