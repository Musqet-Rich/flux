import type { HarnessKind } from '@flux/protocol';

import { chainGate } from './chain-gate.ts';
import { DaemonError } from './daemon-error.ts';
import type { HandlerContext } from './handler-context.ts';

// Whether a session being created is a `chain` manager (ADR 0042 § 1): its Agent is named in
// `chainAgents`, and the chain gate is on. Resolved at create and persisted like `manager`, so a
// later edit of the list never changes a running session. A `chain` manager needs Claude's Stop
// hook (§ 19), so one on any other harness is refused before a worktree is made.

export const resolveChain = (
  ctx: Pick<HandlerContext, 'chainGate' | 'settings'>,
  agent: string | undefined,
  harness: HarnessKind,
): { chain?: boolean } => {
  if (!chainGate.open(ctx) || agent === undefined) return {};
  if (!ctx.settings.getChainAgents().includes(agent)) return {};
  if (harness !== 'claude') {
    throw new DaemonError('bad_params', `chain agent ${agent} must run on claude, not ${harness}`);
  }
  return { chain: true };
};
