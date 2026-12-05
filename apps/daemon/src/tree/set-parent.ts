import type { RpcMethods, TreeChange } from '@flux/protocol';

import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { HandlerContext } from '../handler-context.ts';
import { makeChain } from './make-chain.ts';
import { requireTree } from './require-tree.ts';
import { treeIndex } from './tree-index.ts';
import { treeRules } from './tree-rules.ts';
import { treeTarget } from './tree-target.ts';

// `sessions.setParent` (ADR 0042 § 1): the operator's re-parent. A plain 0025 manager given a
// parent becomes a general in the same call (make-chain.ts); anything else moves under `parent`
// once the tree rules pass, its subtree with it, and keeps running: only a `chain` change closes
// an agent. `null` sends it to Unassigned, except a `chain` manager, which may be re-parented or
// archived but not detached (§ 15): it would become a second root. The router drops the entries
// about a session detached or moved (§§ 15, 20) before the tree changes.

const unassign = (ctx: HandlerContext, record: SessionRecord): TreeChange => {
  if (record.parent !== undefined && record.chain === true) {
    throw new DaemonError(
      'bad_params',
      `session ${record.session} is a chain manager: re-parent or archive it, it cannot be detached`,
    );
  }
  if (record.parent === undefined) return { adopted: [], unassigned: [] };
  ctx.router?.detaching(record.session, null);
  ctx.delivery?.forget(record.session);
  ctx.sessions.clearParent(record.session);
  return { adopted: [], unassigned: [] };
};

export const setParent = (
  ctx: HandlerContext,
  params: RpcMethods['sessions.setParent']['params'],
): Promise<TreeChange> => {
  requireTree(ctx);
  const record = treeTarget.live(ctx.sessions, params.session);
  const { parent } = params;
  if (parent === null) return Promise.resolve(unassign(ctx, record));
  const manager = record.manager === true;
  if (manager && record.chain !== true) return makeChain(ctx, record, parent);
  treeRules(treeIndex(ctx.sessions), {
    session: record.session,
    parent,
    manager,
    chain: record.chain === true,
  });
  ctx.router?.detaching(record.session, parent);
  ctx.sessions.setParent(record.session, parent);
  return Promise.resolve({ adopted: [], unassigned: [] });
};
