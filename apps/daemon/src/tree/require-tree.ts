import { chainGate } from '../chain-gate.ts';
import { DaemonError } from '../daemon-error.ts';

// The operator's tree calls (ADR 0042 § 1: `sessions.setChain`, `sessions.setParent`, and
// `sessions.create`'s `parent`) are refused while the chain gate is off, so no session gets a
// parent or `chain` before routing is built (design note, Consequences).
export const requireTree = (ctx: { chainGate?: boolean }): void => {
  if (chainGate.open(ctx)) return;
  throw new DaemonError('bad_params', 'the manager tree is not switched on in this daemon yet');
};
