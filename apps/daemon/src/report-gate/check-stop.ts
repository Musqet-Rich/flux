import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { SessionStore } from '../create-session-store.ts';
import { gateRole } from './gate-role.ts';
import type { GateFacts, GateNotify, GateVerdict } from './gate-verdict.ts';
import { gateVerdict } from './gate-verdict.ts';

// The daemon's half of the report gate (ADR 0042 § 19): the Stop hook asks whether the running
// turn may end. The daemon decides on every call whether the gate applies (gate-role.ts), so a
// session re-parented since its spawn is judged where it sits now. A turn the operator is part of
// is exempt, and so is one that is the session's own alone (`{self}`); with any other source, a
// `self` counts for nothing (§ 4). A turn whose agent called `flux_compact` is pausing to compact
// and passes too, a trailing question included (ADR 0055). Who the turn is for is the supervisor's live provenance, since a
// write folded into a running turn joins it without logging anything; the log only says where the
// turn started. The turn's facts are its notifies and asks and the assistant text after its last
// notify. That text arrives on stdout while notifies arrive on the control socket, so the log's
// order across the two can lag: the hook's own last message is added to the tail unless it is
// text already logged (after the last notify, or before it when nothing is logged after).

export interface StopCheck {
  session: string;
  // The hook input's `last_assistant_message`.
  tail?: string;
}

export interface CheckStopOptions {
  log: Pick<EventLog, 'lastOfType' | 'typedSince'>;
  sessions: Pick<SessionStore, 'get'>;
  // The running turn's sources (turn-provenance.ts), from the session's supervisor.
  provenance: (session: string) => string[];
  // Whether the agent called `flux_compact` in the running turn (turn-provenance.ts `paused`);
  // absent means it did not.
  compacting?: (session: string) => boolean;
  // The chain gate's test override (chain-gate.ts); absent means the gate constant.
  gate?: boolean;
  // Whether the session's latest agent was spawned with the ask-tool switch off (ADR 0050);
  // absent means it was not.
  askWithheld?: (session: string) => boolean;
}

const exempt = (sources: readonly string[]): boolean =>
  sources.includes('operator') ||
  (sources.length > 0 && sources.every((source) => source === 'self'));

const turnTypes = ['notify', 'ask', 'msg.assistant'] as const;

// The logged text after the last notify, plus the hook's last message when it is newer: when it
// is neither that text's last block nor, with none logged yet, the text logged before the notify.
const tailOf = (after: string[], before: string[], hook: string | undefined): string => {
  const said = hook?.trim() ?? '';
  const known = after.length > 0 ? after : before;
  const seen = [known.join('\n').trim(), (known.at(-1) ?? '').trim()];
  return (said === '' || seen.includes(said) ? after : [...after, said]).join('\n');
};

const factsOf = (
  events: readonly FluxEvent[],
  request: StopCheck,
): Omit<GateFacts, 'role' | 'ask'> => {
  const notifies: GateNotify[] = [];
  const asks: number[] = [];
  let after: string[] = [];
  let before: string[] = [];
  for (const e of events) {
    if (!fluxEvent.isKnown(e)) continue;
    if (e.type === 'notify') {
      notifies.push({ seq: e.seq, level: e.payload.level, summary: e.payload.summary });
      before = after.length > 0 ? after : before;
      after = [];
    } else if (e.type === 'ask') asks.push(e.seq);
    else if (e.type === 'msg.assistant') after.push(e.payload.text);
  }
  return { notifies, asks, tail: tailOf(after, before, request.tail) };
};

export const checkStop = (options: CheckStopOptions, request: StopCheck): GateVerdict => {
  const record = options.sessions.get(request.session);
  const role = gateRole(options.sessions, record, options.gate);
  if (role === null) return {};
  const started = options.log.lastOfType(request.session, 'turn.started');
  if (started === null || exempt(options.provenance(request.session))) return {};
  if (options.compacting?.(request.session) === true) return {};
  const events = options.log.typedSince(request.session, started.seq, turnTypes);
  // The same decision the spawn made: a `chain` manager never has flux_ask, the switch may have
  // taken it from anyone else.
  const ask = record.chain !== true && options.askWithheld?.(request.session) !== true;
  return gateVerdict({ role, ask, ...factsOf(events, request) });
};
