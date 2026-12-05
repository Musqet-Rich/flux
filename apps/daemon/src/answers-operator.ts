import type { SupervisorPool } from './create-supervisor-pool.ts';

// Whether a session's running turn answers the operator's own message (ADR 0049), for the
// notifier at the turn's `turn.ended`: its live sources (turn-provenance.ts) include `operator`
// and the operator did not interrupt it, whose half-finished text is no reply. The pool is
// peeked, never asked to create a supervisor: a session without one runs no turn. Reached through
// a getter, since the pool is built after the notifier.
export const answersOperator =
  (pool: () => Pick<SupervisorPool, 'peek'>) =>
  (session: string): boolean => {
    const supervisor = pool().peek(session);
    if (supervisor === undefined) return false;
    return supervisor.provenance().includes('operator') && !supervisor.interrupted();
  };
