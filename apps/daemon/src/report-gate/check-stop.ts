import type { EventLog } from '../create-event-log.ts';
import type { SessionStore } from '../create-session-store.ts';
import { isGated } from './is-gated.ts';
import type { GateVerdict } from './gate-verdict.ts';
import { gateVerdict } from './gate-verdict.ts';

// The daemon's half of the report gate (ADR 0063 § 4.1): the Stop hook asks whether the running
// turn may end. The daemon decides on every call whether the gate applies (is-gated.ts), so a
// session moved in the tree since its spawn is judged where it sits now. A turn the operator is
// part of is exempt, and so is one that is the session's own alone (`{self}`); with any other
// source, a `self` counts for nothing. That covers the daemon's own compaction path (ADR 0063 § 6):
// its notes turn, `/compact` and resume turn are all `{self}`, while a working turn the compaction
// warning folds into keeps its other sources and still reports before the compaction runs. Who
// the turn is for is the supervisor's live provenance,
// since a write folded into a running turn joins it without logging anything; the log only says
// where the turn started. The turn's facts are its `report` and `notify` events since it started:
// both arrive on the control socket and are logged before the tool call returns, so the hook,
// which runs after the agent's last tool call, never races them.

export interface StopCheck {
  session: string;
}

export interface CheckStopOptions {
  log: Pick<EventLog, 'lastOfType' | 'typedSince'>;
  sessions: Pick<SessionStore, 'get'>;
  // The running turn's sources (turn-provenance.ts), from the session's supervisor.
  provenance: (session: string) => string[];
  // The chain gate's test override (chain-gate.ts); absent means the gate constant.
  gate?: boolean;
}

const exempt = (sources: readonly string[]): boolean =>
  sources.includes('operator') ||
  (sources.length > 0 && sources.every((source) => source === 'self'));

const reportTypes = ['report', 'notify'] as const;

export const checkStop = (options: CheckStopOptions, request: StopCheck): GateVerdict => {
  const record = options.sessions.get(request.session);
  if (!isGated(options.sessions, record, options.gate)) return {};
  const started = options.log.lastOfType(request.session, 'turn.started');
  if (started === null || exempt(options.provenance(request.session))) return {};
  const reports = options.log.typedSince(request.session, started.seq, reportTypes).length;
  return gateVerdict({ reports });
};
