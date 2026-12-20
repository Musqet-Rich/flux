import { guards } from './guards.ts';

// The `report` event (ADR 0063 § 4): a managed session's `flux_report`, the one upward call at a
// turn end, logged on its own log with typed fields so the wake rules never parse text (§ 5.1).
// Unlike the routing audit's loose strings, `kind` and `needs` are closed sets: the wake rule is a
// table over them, so a value outside it is a bug, and a device that predates a later value shows
// that row as an unknown event (protocol.md § 8) rather than misreading it.

const { isString, isRecord, isOneOf } = guards;

const kinds = ['progress', 'done', 'blocked', 'question'] as const;
const needs = ['none', 'manager', 'operator'] as const;

export type ReportKind = (typeof kinds)[number];
export type ReportNeeds = (typeof needs)[number];

// `status` is what happened, `next` what the session does next; both free text for a person,
// never parsed. `needs: operator` is still the manager's to carry up (§ 4.3).
export interface ReportPayload {
  kind: ReportKind;
  status: string;
  needs: ReportNeeds;
  next: string;
}

const is = (v: unknown): v is ReportPayload =>
  isRecord(v) &&
  isOneOf(v['kind'], kinds) &&
  isString(v['status']) &&
  isOneOf(v['needs'], needs) &&
  isString(v['next']);

export const reportPayload: {
  kinds: typeof kinds;
  needs: typeof needs;
  is: typeof is;
} = { kinds, needs, is };
