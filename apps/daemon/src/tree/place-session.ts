import type { HarnessKind } from '@flux/protocol';

import { chainGate } from '../chain-gate.ts';
import { DaemonError } from '../daemon-error.ts';
import type { HandlerContext } from '../handler-context.ts';
import { resolveChain } from '../resolve-chain.ts';
import { requireTree } from './require-tree.ts';
import { tiers } from './tiers.ts';
import { treeIndex } from './tree-index.ts';
import { treeRules } from './tree-rules.ts';

// Where a session being created sits in the manager tree (ADR 0042 § 1), and so its role (ADR
// 0063 § 1). One opened by a `chain` manager reports to it; one the operator creates reports to
// the `parent` they name, if any. Either way the role follows the parent's depth, whatever the
// Agent says: under the Director it is a Lead (`chain`, on Claude for its Stop hook), under a Lead
// a Builder (no manager). Any other session has no parent and keeps its Agent's flags: the
// Director when it is a `chain` Agent the operator opened, else outside the tree. Checked before
// any worktree is made, and only with the chain gate on: with it off no session is `chain`, so
// nothing has a parent, and an operator's `parent` is refused.

export interface PlaceRequest {
  // The manager session opening it with `flux_session_open`, if any.
  opener: string | undefined;
  // The operator's choice on `sessions.create`; a manager's open never names one.
  parent: string | undefined;
  // The saved Agent named, if any, and its resolved `manager` flag.
  agent: string | undefined;
  manager: boolean;
  harness: HarnessKind;
}

// The session's tree fields, written with its row: each flag absent unless on.
export interface Placed {
  parent?: string;
  manager?: true;
  chain?: true;
}

const outside = (
  ctx: Pick<HandlerContext, 'chainGate' | 'sessions' | 'settings'>,
  request: PlaceRequest,
): Placed => {
  const { opener, agent, manager, harness } = request;
  const own: Placed = manager ? { manager: true } : {};
  if (!chainGate.open(ctx)) return own;
  const chain = resolveChain(ctx, { agent, harness, manager }).chain === true;
  if (!chain) return own;
  // A `chain` opener would be its parent, so this opener is a plain 0025 manager.
  if (opener !== undefined) {
    throw new DaemonError('bad_params', 'only the Director opens a chain agent, as a Lead');
  }
  treeRules(treeIndex(ctx.sessions), { manager, chain });
  return { ...own, chain: true };
};

export const placeSession = (
  ctx: Pick<HandlerContext, 'chainGate' | 'sessions' | 'settings'>,
  request: PlaceRequest,
): Placed => {
  if (request.parent !== undefined) requireTree(ctx);
  const tree = treeIndex(ctx.sessions);
  const { opener } = request;
  const opened = opener !== undefined && tree.get(opener)?.chain === true ? opener : undefined;
  const parent = request.parent ?? (chainGate.open(ctx) ? opened : undefined);
  if (parent === undefined) return outside(ctx, request);
  const lead = tree.get(parent)?.chain === true && tiers.childRole(tree, parent) === 'lead';
  treeRules(tree, { parent, manager: lead, chain: lead });
  if (lead && request.harness !== 'claude') {
    throw new DaemonError('bad_params', `a Lead must run on claude, not ${request.harness}`);
  }
  return lead ? { parent, manager: true, chain: true } : { parent };
};
