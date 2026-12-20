import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { ManagerControlOptions, ManagerRequest } from './manager-types.ts';

// While the manager is itself saving its notes and compacting (ADR 0042 § 20), its send, open and
// archive are refused, so it does nothing else in those turns. `session.update` reaches these
// refusals only when it archives (update-target.ts): a rename alone is never refused by them.
const refuseInSequence = (
  options: ManagerControlOptions,
  caller: SessionRecord,
  type: ManagerRequest['type'],
): void => {
  if (type !== 'session.open' && type !== 'session.send' && type !== 'session.update') return;
  const refused = options.supervisor(caller).refusal('manager');
  if (refused !== null) throw new DaemonError('conflict', refused);
};

// Only the operator can drop the operator's words (ADR 0042 § 20): a manager's close or `/clear`
// of a session holding an operator write is refused.
const refuseOperatorHeld = (options: ManagerControlOptions, target: SessionRecord): void => {
  if (!options.supervisor(target).holdsOperator()) return;
  throw new DaemonError(
    'conflict',
    `operator_write_held: session ${target.session} is holding the operator's message while it compacts; only the operator can drop it`,
  );
};

// While the operator holds the target (ADR 0042 § 5), any manager's send, close or answer is
// refused with `operator_active`, a plain manager's included, and so is its archive; a read is not.
const refuseOperatorActive = (
  options: ManagerControlOptions,
  caller: string,
  target: SessionRecord,
  type: ManagerRequest['type'],
): void => {
  if (type === 'session.send' || type === 'session.update' || type === 'session.answer') {
    options.holds?.refuse(caller, target.session);
  }
};

export const managerRefusals: {
  inSequence: typeof refuseInSequence;
  operatorHeld: typeof refuseOperatorHeld;
  operatorActive: typeof refuseOperatorActive;
} = {
  inSequence: refuseInSequence,
  operatorHeld: refuseOperatorHeld,
  operatorActive: refuseOperatorActive,
};
