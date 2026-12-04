import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { SessionStore } from '../create-session-store.ts';
import { gateRole } from './gate-role.ts';
import type { GateFacts, GateNotify, GateVerdict } from './gate-verdict.ts';
import { gateVerdict } from './gate-verdict.ts';

// The daemon's half of the report gate (ADR 0042 § 19): the Stop hook asks whether the running
// turn may end. The daemon decides on every call whether the gate applies (gate-role.ts), so a
// session re-parented since its spawn is judged where it sits now. A turn with any `operator` or
// `self` provenance is exempt. The turn is everything from its `turn.started` on: its top-level
// notifies and asks, and the assistant text after its last notify, which Claude writes to stdout
// before the hook runs (fixtures/claude/README-routing.md). The hook's own copy of the last
// message stands in only when the turn has no notify and no text is logged yet.

export interface StopCheck {
  session: string;
  // The hook input's `last_assistant_message` and whether its `background_tasks` is non-empty.
  tail?: string;
  background?: boolean;
}

export interface CheckStopOptions {
  log: Pick<EventLog, 'lastOfType' | 'read'>;
  sessions: Pick<SessionStore, 'get'>;
  // The chain gate's test override (chain-gate.ts); absent means the gate constant.
  gate?: boolean;
}

const exempt = (provenance: readonly string[]): boolean =>
  provenance.some((source) => source === 'operator' || source === 'self');

const provenanceOf = (started: FluxEvent): string[] =>
  fluxEvent.isKnown(started) && started.type === 'turn.started'
    ? (started.payload.provenance ?? [])
    : [];

// Every event after `from`, page by page.
const after = (log: CheckStopOptions['log'], session: string, from: number): FluxEvent[] => {
  const events: FluxEvent[] = [];
  let since = from;
  let complete = false;
  while (!complete) {
    const page = log.read(session, since);
    events.push(...page.events);
    since = page.events.at(-1)?.seq ?? since;
    complete = page.complete || page.events.length === 0;
  }
  return events;
};

const factsOf = (events: readonly FluxEvent[], request: StopCheck): Omit<GateFacts, 'role'> => {
  const notifies: GateNotify[] = [];
  const asks: number[] = [];
  let texts: string[] = [];
  for (const e of events) {
    if (e.parent !== undefined || !fluxEvent.isKnown(e)) continue;
    if (e.type === 'notify') {
      notifies.push({ seq: e.seq, level: e.payload.level, summary: e.payload.summary });
      texts = [];
    } else if (e.type === 'ask') asks.push(e.seq);
    else if (e.type === 'msg.assistant') texts.push(e.payload.text);
  }
  const logged = texts.join('\n');
  const tail = logged === '' && notifies.length === 0 ? (request.tail ?? '') : logged;
  return { notifies, asks, tail, background: request.background === true };
};

export const checkStop = (options: CheckStopOptions, request: StopCheck): GateVerdict => {
  const record = options.sessions.get(request.session);
  const role = gateRole(options.sessions, record, options.gate);
  if (role === null) return {};
  const started = options.log.lastOfType(request.session, 'turn.started');
  if (started === null || exempt(provenanceOf(started))) return {};
  const events = after(options.log, request.session, started.seq);
  return gateVerdict({ role, ...factsOf(events, request) });
};
