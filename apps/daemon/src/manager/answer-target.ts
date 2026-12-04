import type { SessionRecord } from '../create-session-store.ts';
import { managerAsks } from '../manager-asks.ts';
import type { ManagerControlOptions, ManagerRequest } from './manager-types.ts';

// An answer (ADR 0042 § 9, manager-asks.ts). A `chain` caller only gets here inside its reach
// (chain-scope.ts), which replaces the plain manager's "only the sessions it opened".
export const answerTarget = (
  options: ManagerControlOptions,
  request: Extract<ManagerRequest, { type: 'session.answer' }>,
  caller: SessionRecord,
  target: SessionRecord,
): { answered: string } =>
  managerAsks.answer(options.asks, options.log, request, target, caller.chain === true);
