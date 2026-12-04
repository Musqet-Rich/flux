import { DaemonError } from '../daemon-error.ts';
import type { TreeIndex } from './tree-index.ts';

// No cycle may result (ADR 0042 § 1): a session cannot sit under itself or under one of its own
// descendants. A session not yet created has no descendants, so only a re-parent can trip this.
export const noCycle = (tree: TreeIndex, session: string, parent: string): void => {
  if (session !== parent && !tree.isDescendant(parent, session)) return;
  throw new DaemonError('bad_params', `session ${session} cannot report to ${parent}: a cycle`);
};
