import { chainGate } from '../chain-gate.ts';
import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import type { HandlerContext } from '../handler-context.ts';
import { childCap } from './child-cap.ts';
import type { TreeIndex } from './tree-index.ts';
import { treeIndex } from './tree-index.ts';

// Where an archived session comes back on unarchive (ADR 0042 § 15), before it is shown again.
// - A child whose parent is not a `chain` manager, or is archived or gone, goes to Unassigned, and
//   so does one whose parent has no room left, as § 15 does for any child that runs out of room.
//   A `down` parent keeps it: down is not archived, and § 10 escalates for it.
// - It comes back non-chain if it went to Unassigned (it never silently becomes the field
//   marshal; the operator adopts it), or if it was a root and another root exists.
// - Coming back non-chain, its live children go to Unassigned, a general among them losing
//   `chain` too: nothing sits under a non-chain parent, and nothing becomes a second root.
// Only with the chain gate on: with it off nothing has a parent or is `chain`.

const fits = (tree: TreeIndex, parent: string, session: string): boolean => {
  const found = tree.get(parent);
  if (found?.chain !== true || found.archived === true) return false;
  try {
    childCap(tree, parent, session);
    return true;
  } catch {
    return false;
  }
};

// A session losing `chain` sends each live child to Unassigned: no parent, and never `chain`, so
// it is never a root (the operator adopts it). A child that was `chain` loses it in turn, so its
// own children follow, all the way down. The walk cannot loop: each session has one parent, so
// every one it reaches descends from the session being unarchived, which is archived in `tree` and
// so never anyone's live child.
const unchain = (sessions: SessionStore, tree: TreeIndex, session: string): void => {
  sessions.clearChain(session);
  for (const child of tree.liveChildren(session)) {
    sessions.clearParent(child.session);
    if (child.chain === true) unchain(sessions, tree, child.session);
  }
};

export const rejoinTree = (
  ctx: Pick<HandlerContext, 'chainGate' | 'sessions'>,
  record: SessionRecord,
): void => {
  if (!chainGate.open(ctx)) return;
  const { session, parent } = record;
  const tree = treeIndex(ctx.sessions);
  const unassigned = parent !== undefined && !fits(tree, parent, session);
  if (unassigned) ctx.sessions.clearParent(session);
  const secondRoot = parent === undefined && tree.roots().some((s) => s.session !== session);
  if (record.chain !== true || !(unassigned || secondRoot)) return;
  unchain(ctx.sessions, tree, session);
};
