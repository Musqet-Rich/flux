import { chainGate } from '../chain-gate.ts';
import type { HandlerContext } from '../handler-context.ts';
import { marshalOpensChain } from './marshal-opens-chain.ts';
import { treeIndex } from './tree-index.ts';
import { treeRules } from './tree-rules.ts';

// Where a session being created sits in the manager tree (ADR 0042 § 1). One opened by a `chain`
// manager reports to it; one the operator or a plain manager opens has no parent, and is the field
// marshal when it is `chain`. Checked before any worktree is made, and only with the chain gate
// on: with it off no session is `chain`, so nothing has a parent.

export interface PlaceRequest {
  // The manager session opening it with `flux_session_open`, if any.
  opener: string | undefined;
  manager: boolean;
  chain: boolean;
}

export const placeSession = (
  ctx: Pick<HandlerContext, 'chainGate' | 'sessions'>,
  request: PlaceRequest,
): { parent?: string } => {
  if (!chainGate.open(ctx)) return {};
  const { opener, manager, chain } = request;
  const tree = treeIndex(ctx.sessions);
  if (chain && opener !== undefined) marshalOpensChain(tree, opener);
  const parent = opener !== undefined && tree.get(opener)?.chain === true ? opener : undefined;
  treeRules(tree, { ...(parent === undefined ? {} : { parent }), manager, chain });
  return parent === undefined ? {} : { parent };
};
