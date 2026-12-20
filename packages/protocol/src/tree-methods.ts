import { guards } from './guards.ts';

// The operator's manager-tree calls (ADR 0042 § 1, protocol.md § 7), merged into `RpcMethods`.
// Both answer with the sessions the call moved besides the one named: `adopted` now report to it
// (a plain manager made `chain` takes the parentless sessions it opened, as the tree rules allow),
// and `unassigned` are left in Unassigned: children of a manager that lost `chain`, and opened
// sessions that could not be placed (past the child cap, or a manager that must be placed by hand).
// Until the chain gate flips, a daemon refuses them as `bad_params`.

// The fixed tiers by depth (ADR 0063 § 1): the Director is the one parentless `chain` manager
// (depth 0) and opens Leads only, a Lead is a `chain` manager under it (depth 1) and opens
// Builders only, and a Builder opens nothing (depth 2, or a parentless session that is no
// manager). A plain 0025 manager is outside the tiers and has none. The wire carries the role as a
// loose string (`SessionSummary.tier`, an `open`'s `tier`), so a later value never fails a cached
// guard.
export type SessionRole = 'director' | 'lead' | 'builder';

// The `open` event (protocol.md § 5), on the parent's log when a session joins the tree at
// create: the operator's info card for the open (ADR 0063 § 1.4). `session` is the new session,
// `tier` its role, `by` the manager that opened it, absent when the operator did.
export interface OpenPayload {
  session: string;
  title: string;
  tier: string;
  repo: string;
  branch: string;
  harness: string;
  by?: string;
}

export interface TreeChange {
  adopted: string[];
  unassigned: string[];
}

export interface TreeMethods {
  // Sets or clears `chain` on an idle manager; like `sessions.restart`, it closes the agent.
  'sessions.setChain': { params: { session: string; chain: boolean }; result: TreeChange };
  // Re-parents a session under a live `chain` manager, or to Unassigned with `null`.
  'sessions.setParent': {
    params: { session: string; parent: string | null };
    result: TreeChange;
  };
  // Ends the session's operator hold (§ 5), its managers told "released by operator". With no
  // session it is "resume all": it lifts § 12's deliveries pause after a restart. Refused like the
  // two above while the chain gate is closed.
  'sessions.release': { params: { session?: string }; result: Record<string, never> };
}

const { isString, isBoolean, isRecord, isOptional } = guards;

const isFilled = (v: unknown): v is string => isString(v) && v.length > 0;

const withSession = (v: unknown): v is Record<string, unknown> & { session: string } =>
  isRecord(v) && isString(v['session']);

type Params = { [M in keyof TreeMethods]: (v: unknown) => v is TreeMethods[M]['params'] };

// Their params' guards, spread into rpc-methods.ts's `rpcMethods`.
const params: Params = {
  'sessions.setChain': (v): v is TreeMethods['sessions.setChain']['params'] =>
    withSession(v) && isBoolean(v['chain']),
  'sessions.setParent': (v): v is TreeMethods['sessions.setParent']['params'] =>
    withSession(v) && (v['parent'] === null || isFilled(v['parent'])),
  'sessions.release': (v): v is TreeMethods['sessions.release']['params'] =>
    isRecord(v) && isOptional(v['session'], isFilled),
};

const openEvent = (v: unknown): v is OpenPayload =>
  isRecord(v) &&
  isFilled(v['session']) &&
  isString(v['title']) &&
  isString(v['tier']) &&
  isString(v['repo']) &&
  isString(v['branch']) &&
  isString(v['harness']) &&
  isOptional(v['by'], isFilled);

// `openEvent` is spread into event-payloads.ts's guards as `open`.
export const treeMethods: { params: Params; openEvent: typeof openEvent } = { params, openEvent };
