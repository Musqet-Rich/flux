import { chainGate } from '../chain-gate.ts';
import type { HandlerContext } from '../handler-context.ts';
import { sessionLifecycle } from '../session-lifecycle.ts';
import { tiers } from '../tree/tiers.ts';
import { treeIndex } from '../tree/tree-index.ts';

// A revive's unarchive (ADR 0063 § 13.3): it counts against its parent's cap and is refused at
// it, where the operator's unarchive sends the session to Unassigned instead (tree/rejoin-tree.ts).
// A parent that is no live `chain` manager has no cap to meet: the unarchive places it as usual.
export const reviveSession = async (ctx: HandlerContext, session: string): Promise<void> => {
  const { parent } = ctx.sessions.get(session);
  if (parent !== undefined && chainGate.open(ctx)) {
    const tree = treeIndex(ctx.sessions);
    const above = tree.get(parent);
    if (above?.chain === true && above.archived !== true)
      tiers.refuseFull(tree, parent, { session });
  }
  await sessionLifecycle.unarchive(ctx, session);
};
