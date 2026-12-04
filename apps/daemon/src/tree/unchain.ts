import type { SessionStore } from '../create-session-store.ts';
import type { TreeIndex } from './tree-index.ts';

// A session losing `chain` sends each live child to Unassigned (ADR 0042 §§ 1, 15): no parent,
// and never `chain`, so it is never a root (the operator adopts it). A child that was `chain`
// loses it in turn, so its own children follow, all the way down. `plan` is the walk, read from
// the tree as it stands, so a caller can check the sessions first; `apply` writes it. A session
// already seen is skipped, so a cycle in the stored data cannot loop.

export interface UnchainPlan {
  // The session and every `chain` manager below it, in walk order.
  unchained: string[];
  // Every live child of one of those, each losing its parent.
  unassigned: string[];
}

const plan = (tree: TreeIndex, session: string): UnchainPlan => {
  const unchained = [session];
  const unassigned: string[] = [];
  const seen = new Set(unchained);
  const walk = (manager: string): void => {
    for (const child of tree.liveChildren(manager)) {
      if (seen.has(child.session)) continue;
      seen.add(child.session);
      unassigned.push(child.session);
      if (child.chain !== true) continue;
      unchained.push(child.session);
      walk(child.session);
    }
  };
  walk(session);
  return { unchained, unassigned };
};

const apply = (sessions: SessionStore, change: UnchainPlan): void => {
  for (const session of change.unchained) sessions.clearChain(session);
  for (const session of change.unassigned) sessions.clearParent(session);
};

export const unchain: { plan: typeof plan; apply: typeof apply } = { plan, apply };
