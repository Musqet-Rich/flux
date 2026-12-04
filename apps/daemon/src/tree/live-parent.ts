import { DaemonError } from '../daemon-error.ts';
import type { TreeIndex } from './tree-index.ts';

// A session's parent must be a live `chain` manager (ADR 0042 §§ 1, 5): known, `chain`, and
// neither archived nor down.
export const liveParent = (tree: TreeIndex, parent: string): void => {
  const found = tree.get(parent);
  if (found?.chain === true && found.archived !== true && found.down !== true) return;
  throw new DaemonError('bad_params', `session ${parent} is not a live chain manager`);
};
