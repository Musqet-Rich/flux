import type { RpcMethods, TreeChange } from '@flux/protocol';

import type { SessionRecord } from '../create-session-store.ts';
import type { HandlerContext } from '../handler-context.ts';
import { sessionLifecycle } from '../session-lifecycle.ts';
import { makeChain } from './make-chain.ts';
import { requireTree } from './require-tree.ts';
import { treeIndex } from './tree-index.ts';
import { treeTarget } from './tree-target.ts';
import { unchain } from './unchain.ts';

// `sessions.setChain` (ADR 0042 § 1). On: an idle plain manager becomes `chain`, the field
// marshal when parentless (make-chain.ts). Off: it loses `chain` as an unarchived second root does
// (§ 15, unchain.ts): its live children go to Unassigned, a general among them losing `chain` too,
// and it leaves its own parent, since a plain manager never sits under a `chain` one. Every
// session losing `chain` must be idle, and each has its agent closed. Setting what is already set
// changes nothing.

const dropChain = (ctx: HandlerContext, record: SessionRecord): Promise<TreeChange> => {
  const plan = unchain.plan(treeIndex(ctx.sessions), record.session);
  for (const session of plan.unchained) treeTarget.idle(ctx.sessions.get(session));
  unchain.apply(ctx.sessions, plan);
  if (record.parent !== undefined) ctx.sessions.clearParent(record.session);
  const closing = plan.unchained.map((session) => sessionLifecycle.restart(ctx, { session }));
  return Promise.all(closing).then(() => ({ adopted: [], unassigned: plan.unassigned }));
};

export const setChain = (
  ctx: HandlerContext,
  params: RpcMethods['sessions.setChain']['params'],
): Promise<TreeChange> => {
  requireTree(ctx);
  const record = treeTarget.live(ctx.sessions, params.session);
  if (params.chain === (record.chain === true))
    return Promise.resolve({ adopted: [], unassigned: [] });
  return params.chain ? makeChain(ctx, record, record.parent) : dropChain(ctx, record);
};
