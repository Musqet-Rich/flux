import { DaemonError } from '../daemon-error.ts';
import type { TreeIndex } from './tree-index.ts';

// A daemon has at most one non-archived parentless `chain` manager, the field marshal (ADR 0042
// § 1). An orphaned general keeps its archived marshal as parent, so it is never a second root.
// `session` is the one becoming a root, never counted against itself.
export const oneRoot = (tree: TreeIndex, session?: string): void => {
  const other = tree.roots().find((s) => s.session !== session);
  if (other === undefined) return;
  throw new DaemonError(
    'conflict',
    `session ${other.session} is already the field marshal, and there can be only one`,
  );
};
