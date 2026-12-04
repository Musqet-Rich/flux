import { DaemonError } from '../daemon-error.ts';
import type { TreeIndex } from './tree-index.ts';

// Only the field marshal may open a `chain` Agent, which makes a general (ADR 0042 § 1): the
// opener must be the live parentless `chain` manager.
export const marshalOpensChain = (tree: TreeIndex, opener: string): void => {
  const found = tree.get(opener);
  if (found?.chain === true && found.parent === undefined && found.archived !== true) return;
  throw new DaemonError('bad_params', 'only the field marshal may open a chain agent');
};
