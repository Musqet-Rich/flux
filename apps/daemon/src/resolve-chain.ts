import type { HarnessKind } from '@flux/protocol';

import { chainGate } from './chain-gate.ts';
import { DaemonError } from './daemon-error.ts';
import type { HandlerContext } from './handler-context.ts';

// Whether a session being created is a `chain` manager (ADR 0042 § 1): its Agent is named in
// `chainAgents` and has `manager` on (a stale list never makes a `chain` non-manager), and the
// chain gate is on. Resolved at create and persisted like `manager`, so a later edit of the list
// never changes a running session. A `chain` manager needs Claude's Stop hook (§ 19), so one on any
// other harness is refused before a worktree is made. Until the tree rules land (S2-03: only the
// field marshal may open a `chain` Agent), a manager opening one is refused too.

export interface ChainRequest {
  agent: string | undefined;
  harness: HarnessKind;
  // The resolved Agent's `manager` flag.
  manager: boolean;
  // The manager session opening it with `flux_session_open`, if any.
  opener: string | undefined;
}

export const resolveChain = (
  ctx: Pick<HandlerContext, 'chainGate' | 'settings'>,
  request: ChainRequest,
): { chain?: boolean } => {
  const { agent, harness, manager, opener } = request;
  if (!chainGate.open(ctx) || agent === undefined) return {};
  if (!ctx.settings.getChainAgents().includes(agent)) return {};
  if (opener !== undefined) {
    throw new DaemonError('bad_params', `a manager cannot open chain agent ${agent} yet`);
  }
  if (!manager) return {};
  if (harness !== 'claude') {
    throw new DaemonError('bad_params', `chain agent ${agent} must run on claude, not ${harness}`);
  }
  return { chain: true };
};
