import { guards } from './guards.ts';

// The operator's manager-tree calls (ADR 0042 § 1, protocol.md § 7), merged into `RpcMethods`.
// Both answer with the sessions the call moved besides the one named: `adopted` now report to it
// (a plain manager made `chain` takes the parentless sessions it opened, as the tree rules allow),
// and `unassigned` are left in Unassigned: children of a manager that lost `chain`, and opened
// sessions that could not be placed (past the child cap, or a manager that must be placed by hand).
// Until the chain gate flips, a daemon refuses them as `bad_params`.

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

export const treeMethods: { params: Params } = { params };
