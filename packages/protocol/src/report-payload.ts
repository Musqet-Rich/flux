import { guards } from './guards.ts';

// The `report` event (ADR 0063 § 4): a managed session's `flux_report`, the one upward call at a
// turn end, logged on its own log with typed fields so the wake rules never parse text (§ 5.1).
// `kind` and `needs` are closed sets where they enter the box (`typed`: the control socket and
// the tool), since the wake rule is a table over them. On the wire they are loose strings (`is`),
// as the routing audit's kinds are: a payload failing its guard is dropped as corrupt, not shown
// as unknown, so a strict guard would make a cached device refuse a whole sync page once a later
// box adds a value (protocol.md § 8).

const { isString, isRecord, isOneOf } = guards;

const kinds = ['progress', 'done', 'blocked', 'question'] as const;
const needs = ['none', 'manager', 'operator'] as const;

export type ReportKind = (typeof kinds)[number];
export type ReportNeeds = (typeof needs)[number];

// `status` is what happened, `next` what the session does next; both free text for a person,
// never parsed. `needs: operator` is still the manager's to carry up (§ 4.3). A `ReportKind` and
// a `ReportNeeds` today, read as strings so a later value still reads.
export interface ReportPayload {
  kind: string;
  status: string;
  needs: string;
  next: string;
}

// What a report is when the box takes it in: the closed sets.
export interface ReportFields extends ReportPayload {
  kind: ReportKind;
  needs: ReportNeeds;
}

const is = (v: unknown): v is ReportPayload =>
  isRecord(v) &&
  isString(v['kind']) &&
  isString(v['status']) &&
  isString(v['needs']) &&
  isString(v['next']);

const typed = (v: unknown): v is ReportFields =>
  is(v) && isOneOf(v.kind, kinds) && isOneOf(v.needs, needs);

export const reportPayload: {
  kinds: typeof kinds;
  needs: typeof needs;
  is: typeof is;
  typed: typeof typed;
} = { kinds, needs, is, typed };
