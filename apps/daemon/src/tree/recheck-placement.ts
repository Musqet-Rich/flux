import { chainGate } from '../chain-gate.ts';
import type { HandlerContext } from '../handler-context.ts';
import { treeIndex } from './tree-index.ts';
import { treeRules } from './tree-rules.ts';

// The tree rules again (ADR 0042 § 1), on a fresh index, just before a create inserts its row. The
// first check (place-session.ts) runs before the worktree is made, so a create racing it (two
// field marshals at once, a ninth child) can pass it too; this one runs with no await before the
// insert, so the second to insert is refused. Synchronous, and only with the chain gate on.

export interface PlacedSpec {
  parent?: string;
  resolution: { manager?: boolean; chain?: boolean };
}

export const recheckPlacement = (
  ctx: Pick<HandlerContext, 'chainGate' | 'sessions'>,
  spec: PlacedSpec,
): void => {
  if (!chainGate.open(ctx)) return;
  treeRules(treeIndex(ctx.sessions), {
    ...(spec.parent === undefined ? {} : { parent: spec.parent }),
    manager: spec.resolution.manager === true,
    chain: spec.resolution.chain === true,
  });
};
