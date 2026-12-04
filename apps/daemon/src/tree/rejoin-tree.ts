import { chainGate } from '../chain-gate.ts';
import type { SessionRecord } from '../create-session-store.ts';
import type { HandlerContext } from '../handler-context.ts';
import { childCap } from './child-cap.ts';
import type { TreeIndex } from './tree-index.ts';
import { treeIndex } from './tree-index.ts';

// Where an archived session comes back on unarchive (ADR 0042 § 15), before it is shown again. A
// child whose parent is archived (or gone) goes to Unassigned, and so does one whose parent has no
// room left, as § 15 does for any child that runs out of room. Then one that would make a second
// root comes back as a non-chain session. A `down` parent keeps it: down is not archived, and § 10
// escalates for it. Only with the chain gate on: with it off nothing has a parent or is `chain`.

const fits = (tree: TreeIndex, parent: string, session: string): boolean => {
  const found = tree.get(parent);
  if (found === undefined || found.archived === true) return false;
  try {
    childCap(tree, parent, session);
    return true;
  } catch {
    return false;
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
  const parentless = parent === undefined || unassigned;
  const otherRoot = tree.roots().some((s) => s.session !== session);
  if (record.chain === true && parentless && otherRoot) ctx.sessions.clearChain(session);
};
