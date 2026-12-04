// The operator's manager-tree calls (ADR 0042 § 1, protocol.md § 7), merged into `RpcMethods`.
// Both answer with the sessions the call moved besides the one named: `adopted` now report to it
// (a plain manager made `chain` takes the parentless sessions it opened, up to the child cap), and
// `unassigned` lost their parent (left over past the cap, or under a manager that lost `chain`).
// Until the chain gate flips, a daemon refuses both as `bad_params`.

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
}
