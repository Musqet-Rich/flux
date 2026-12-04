import { DaemonError } from '../daemon-error.ts';
import type { TreeIndex } from './tree-index.ts';

// Managers sit only at depth 0 or 1, everything else at depth 2 or less (ADR 0042 § 1), the field
// marshal being depth 0. Only `chain` managers have children, so a subtree moved under a parent
// that passes this for its manager keeps every descendant within depth 2 too.
const managerDepth = 1;
const sessionDepth = 2;

export const depthLimit = (tree: TreeIndex, parent: string, manager: boolean): void => {
  const depth = tree.depth(parent) + 1;
  const limit = manager ? managerDepth : sessionDepth;
  if (depth <= limit) return;
  const what = manager ? 'a manager' : 'a session';
  throw new DaemonError(
    'bad_params',
    `${what} may sit at depth ${String(limit)} at most, and under ${parent} it would be at depth ${String(depth)}`,
  );
};
