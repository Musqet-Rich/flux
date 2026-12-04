import { chainGate } from '../chain-gate.ts';
import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import type { GateRole } from './gate-verdict.ts';

// Who the report gate covers (ADR 0042 § 19), read from the store at each call so a session
// re-parented while running is judged by where it sits now: a Claude session that is a `chain`
// manager, or whose parent is one, while the chain gate (routing) is on. Null for everything else,
// which spawns and stops exactly as before. `gate` is the test override `DaemonConfig.chainGate`.

const isChain = (sessions: Pick<SessionStore, 'get'>, session: string): boolean => {
  try {
    return sessions.get(session).chain === true;
  } catch {
    return false;
  }
};

export const gateRole = (
  sessions: Pick<SessionStore, 'get'>,
  record: SessionRecord,
  gate: boolean | undefined,
): GateRole | null => {
  if (!chainGate.open(gate === undefined ? {} : { chainGate: gate })) return null;
  if (record.harness !== 'claude') return null;
  if (record.chain === true) return 'manager';
  return record.parent !== undefined && isChain(sessions, record.parent) ? 'captain' : null;
};
