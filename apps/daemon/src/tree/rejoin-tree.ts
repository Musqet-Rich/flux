import { chainGate } from '../chain-gate.ts';
import type { SessionRecord } from '../create-session-store.ts';
import type { HandlerContext } from '../handler-context.ts';
import type { TreeIndex } from './tree-index.ts';
import { treeIndex } from './tree-index.ts';
import { tiers } from './tiers.ts';
import { unchain } from './unchain.ts';

// Where an archived session comes back on unarchive (ADR 0042 § 15), before it is shown again.
// - A child whose parent is not a `chain` manager, or is archived or gone, goes to Unassigned, and
//   so does one whose parent has no room left, as § 15 does for any child that runs out of room,
//   and one its tier no longer allows there (a v1.8.0 Builder under the Director, ADR 0063 § 1).
//   A `down` parent keeps it: down is not archived, and § 10 escalates for it.
// - It comes back non-chain if it went to Unassigned (it never silently becomes the field
//   marshal; the operator adopts it), or if it was a root and another root exists.
// - Coming back non-chain, its live children go to Unassigned, a general among them losing
//   `chain` too: nothing sits under a non-chain parent, and nothing becomes a second root.
// Only with the chain gate on: with it off nothing has a parent or is `chain`.

const fits = (tree: TreeIndex, parent: string, record: SessionRecord): boolean => {
  const found = tree.get(parent);
  if (found?.chain !== true || found.archived === true) return false;
  return tiers.fits(tree, parent, record);
};

export const rejoinTree = (
  ctx: Pick<HandlerContext, 'chainGate' | 'sessions' | 'router'>,
  record: SessionRecord,
): void => {
  if (!chainGate.open(ctx)) return;
  const { session, parent } = record;
  const tree = treeIndex(ctx.sessions);
  const unassigned = parent !== undefined && !fits(tree, parent, record);
  if (unassigned) ctx.sessions.clearParent(session);
  const secondRoot = parent === undefined && tree.roots().some((s) => s.session !== session);
  if (record.chain !== true || !(unassigned || secondRoot)) return;
  const plan = unchain.plan(tree, session);
  ctx.router?.unchaining(plan, false);
  unchain.apply(ctx.sessions, plan);
};
