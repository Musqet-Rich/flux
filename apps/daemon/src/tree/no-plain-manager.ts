import { DaemonError } from '../daemon-error.ts';

// Only a `chain` manager joins the tree as a manager (ADR 0042 § 1, amending 0025 § 6): a plain
// 0025 manager under a `chain` parent is refused, as a manager opening another manager is.
export const noPlainManager = (placement: { manager: boolean; chain: boolean }): void => {
  if (!placement.manager || placement.chain) return;
  throw new DaemonError('bad_params', 'a plain manager cannot report to a chain manager');
};
