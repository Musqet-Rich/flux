import type { SessionSummary } from '@flux/protocol';

// The manager tree as persisted (ADR 0042 § 1), indexed once from the session list so each rule
// and scope check walks it without a query per step. A walk stops at a session it has already
// seen, so a cycle in the stored data can never hang the daemon.

export interface TreeIndex {
  // The session, or undefined when the store does not know it.
  get: (session: string) => SessionSummary | undefined;
  // Its ancestors, nearest first, through archived ones too.
  ancestors: (session: string) => string[];
  // Its depth: 0 for a session with no parent.
  depth: (session: string) => number;
  // Whether `session` sits anywhere below `ancestor`.
  isDescendant: (session: string, ancestor: string) => boolean;
  // Its non-archived children.
  liveChildren: (session: string) => SessionSummary[];
  // The non-archived `chain` managers with no parent: the field marshal, at most one.
  roots: () => SessionSummary[];
}

export const treeIndex = (sessions: { list: () => SessionSummary[] }): TreeIndex => {
  const all = sessions.list();
  const byId = new Map(all.map((s) => [s.session, s]));
  const ancestors = (session: string): string[] => {
    const seen = new Set([session]);
    const found: string[] = [];
    let parent = byId.get(session)?.parent;
    while (parent !== undefined && !seen.has(parent)) {
      seen.add(parent);
      found.push(parent);
      parent = byId.get(parent)?.parent;
    }
    return found;
  };
  return {
    get: (session) => byId.get(session),
    ancestors,
    depth: (session) => ancestors(session).length,
    isDescendant: (session, ancestor) => ancestors(session).includes(ancestor),
    liveChildren: (session) => all.filter((s) => s.parent === session && s.archived !== true),
    roots: () =>
      all.filter((s) => s.chain === true && s.parent === undefined && s.archived !== true),
  };
};
