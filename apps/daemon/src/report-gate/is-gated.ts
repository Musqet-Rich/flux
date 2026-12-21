import { chainGate } from '../chain-gate.ts';
import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import { hasManager } from '../tree/has-manager.ts';

// Who the report gate covers (ADR 0063 § 4.1): a managed Claude session, read from the store at
// each call so a session moved in the tree while it runs is judged by where it sits now. Managed
// is the rule flux_report is listed and accepted by (tree/has-manager.ts): a parent that is not
// archived. A top-level session, the Director included, is never gated; nor is any session while
// the chain gate is off. Pi and opencode have no Stop hook. `gate` is the test override
// `DaemonConfig.chainGate`.

export const isGated = (
  sessions: Pick<SessionStore, 'get'>,
  record: SessionRecord,
  gate: boolean | undefined,
): boolean =>
  chainGate.open(gate === undefined ? {} : { chainGate: gate }) &&
  record.harness === 'claude' &&
  hasManager(sessions, record.session);
