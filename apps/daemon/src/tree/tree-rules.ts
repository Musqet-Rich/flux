import { liveParent } from './live-parent.ts';
import { noCycle } from './no-cycle.ts';
import { oneRoot } from './one-root.ts';
import type { TreeIndex } from './tree-index.ts';
import { tiers } from './tiers.ts';

// What every open and re-parent must satisfy (ADR 0042 § 1, tiers by ADR 0063 § 1), each rule in
// its own file. A parentless session is outside the tree unless it is `chain`, when it is the one
// root, the Director.

export interface Placement {
  // The session being placed; absent for one not yet created.
  session?: string;
  parent?: string;
  manager: boolean;
  chain: boolean;
}

export const treeRules = (tree: TreeIndex, placement: Placement): void => {
  const { session, parent, chain } = placement;
  if (parent === undefined) {
    if (chain) oneRoot(tree, session);
    return;
  }
  liveParent(tree, parent);
  if (session !== undefined) noCycle(tree, session, parent);
  tiers.rule(tree, parent, placement);
};
