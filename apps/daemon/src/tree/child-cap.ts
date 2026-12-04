import { DaemonError } from '../daemon-error.ts';
import type { TreeIndex } from './tree-index.ts';

// A parent has fewer than 8 non-archived children before one more joins it (ADR 0042 § 1).
// `session` is the one joining, never counted against itself on a re-parent.
const maxChildren = 8;

export const childCap = (tree: TreeIndex, parent: string, session?: string): void => {
  const children = tree.liveChildren(parent).filter((s) => s.session !== session);
  if (children.length < maxChildren) return;
  throw new DaemonError(
    'conflict',
    `session ${parent} already has ${String(maxChildren)} children: archive one, or put this under another manager`,
  );
};
