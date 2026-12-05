import { guards } from './guards.ts';

// The routing audit events (ADR 0042 § 16), kept beside event-payloads.ts, which spreads them in.
// Every value set here (entry kinds, escalation reasons) is a loose string, so a later value
// never fails a cached device's guard (protocol.md § 8).

const { isString, isBoolean, isRecord, isArrayOf, isOptional } = guards;

export interface RoutingPayloads {
  // On a child's log: one of its outcomes went to a manager's inbox. `target` is that manager,
  // `entryId` the entry (copies to several managers share it), `kind` the entry kind (`ask`,
  // `done`, `blocked`, `info`, `stopped`, `crashed`, `restarted`, `idle`, `context-high`, …),
  // `waking` whether it wakes the manager or waits as digest.
  routed: { target: string; entryId: string; kind: string; waking: boolean };
  // On a manager's log: a delivery, or entries riding along with the operator's message.
  // `entries` are the entry ids it carried, `superseded` those they had replaced (§ 7).
  // `operator` is true when they rode along with the operator's message, which no paced-wake
  // count (§ 6's counters, § 10's in-flight clock, § 11's breaker) includes; absent otherwise.
  wake: { entries: string[]; superseded: string[]; operator?: boolean };
  // On a child's log: an entry or outcome went to the phone instead of the manager (§ 10).
  // `reason` is `stuck`, `last_call`, `rate_limited`, `parent_down`, `storm`, `routing_off` or
  // `unchained` (an open set); `entryId` and
  // `target` (the manager whose inbox it left) are absent when no entry was made. A
  // `rate_limited` row goes on the held manager's own log, naming it as `target`.
  escalated: { reason: string; entryId?: string; target?: string };
}

type RoutingGuards = {
  [T in keyof RoutingPayloads]: (value: unknown) => value is RoutingPayloads[T];
};

const isStrings = (value: unknown): value is string[] => isArrayOf(value, isString);

export const routingPayloads: RoutingGuards = {
  routed: (v): v is RoutingPayloads['routed'] =>
    isRecord(v) &&
    isString(v['target']) &&
    isString(v['entryId']) &&
    isString(v['kind']) &&
    isBoolean(v['waking']),
  wake: (v): v is RoutingPayloads['wake'] =>
    isRecord(v) &&
    isStrings(v['entries']) &&
    isStrings(v['superseded']) &&
    isOptional(v['operator'], isBoolean),
  escalated: (v): v is RoutingPayloads['escalated'] =>
    isRecord(v) &&
    isString(v['reason']) &&
    isOptional(v['entryId'], isString) &&
    isOptional(v['target'], isString),
};
