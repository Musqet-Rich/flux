import { isSameSeen } from './is-same-seen.ts';
import type { Going } from './look-at-worktrees.ts';
import type { Seen } from './seen-in.ts';

// Why it stays, if it is not as the person was shown it. Nothing if it goes.
export const whyKept = (
  agreed: readonly Going[],
  folder: string,
  seen: Seen,
): string | undefined => {
  if ('why' in seen) return seen.why;
  const shown = agreed.find((one) => one.folder === folder);
  if (shown === undefined) return 'It was not among those that you said yes to.';
  return isSameSeen(shown, seen)
    ? undefined
    : 'What git ignores in it was changed after you were asked.';
};
