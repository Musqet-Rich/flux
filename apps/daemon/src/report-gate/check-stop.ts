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
// `self` counts for nothing (§ 4). Who the turn is for is the supervisor's live provenance, since a
// write folded into a running turn joins it without logging anything; the log only says where the
// turn started. The turn's facts are its notifies and asks and the assistant text after its last
// notify. That text arrives on stdout while notifies arrive on the control socket, so the log's
// order across the two can lag: when nothing is logged after the last notify, the hook's own last
// message is the tail unless it is the text already logged before that notify.

export interface StopCheck {
  session: string;
  // The hook input's `last_assistant_message` and whether its `background_tasks` is non-empty.
  tail?: string;
  background?: boolean;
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

const turnTypes = ['notify', 'ask', 'msg.assistant'] as const;

const tailOf = (after: string[], before: string | undefined, hook: string | undefined): string => {
  if (after.length > 0) return after.join('\n');
  return hook === undefined || hook === before ? '' : hook;
};

const factsOf = (events: readonly FluxEvent[], request: StopCheck): Omit<GateFacts, 'role'> => {
  const notifies: GateNotify[] = [];
  const asks: number[] = [];
  let after: string[] = [];
  let before: string | undefined;
  for (const e of events) {
    if (!fluxEvent.isKnown(e)) continue;
    if (e.type === 'notify') {
      notifies.push({ seq: e.seq, level: e.payload.level, summary: e.payload.summary });
      before = after.at(-1) ?? before;
      after = [];
    } else if (e.type === 'ask') asks.push(e.seq);
    else if (e.type === 'msg.assistant') after.push(e.payload.text);
  }
  const tail = tailOf(after, before, request.tail);
  return { notifies, asks, tail, background: request.background === true };
};

export const checkStop = (options: CheckStopOptions, request: StopCheck): GateVerdict => {
  const record = options.sessions.get(request.session);
  const role = gateRole(options.sessions, record, options.gate);
  if (role === null) return {};
  const started = options.log.lastOfType(request.session, 'turn.started');
  if (started === null || exempt(options.provenance(request.session))) return {};
  const events = options.log.typedSince(request.session, started.seq, turnTypes);
  return gateVerdict({ role, ...factsOf(events, request) });
};
