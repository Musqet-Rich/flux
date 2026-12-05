import type { SessionStore } from '../create-session-store.ts';
import { entryText } from '../routing/entry-text.ts';
import type { Draft } from '../routing/route-drafts.ts';
import { routePlan } from '../routing/route-plan.ts';
import { treeIndex } from '../tree/tree-index.ts';

// What an operator hold (ADR 0042 § 5) reads of the tree, pure over the stores: where a hold may
// exist, which managers its end can note, and the end's notes.

// A hold starts only on a non-archived session that is `chain` or has a live `chain` ancestor.
const starts = (sessions: SessionStore, session: string): boolean => {
  const tree = treeIndex(sessions);
  const s = tree.get(session);
  if (s === undefined || s.archived === true) return false;
  return s.chain === true || routePlan.nearestLive(tree, session) !== null;
};

// It stands while the session is not archived and is `chain` or has a non-archived `chain`
// ancestor: detached, unchained or archived, it is dropped. A `down` ancestor doesn't drop it,
// since `down` passes (§ 10).
const stands = (sessions: SessionStore, session: string): boolean => {
  const tree = treeIndex(sessions);
  const s = tree.get(session);
  if (s === undefined || s.archived === true) return false;
  const chained = (id: string): boolean => {
    const a = tree.get(id);
    return a?.chain === true && a.archived !== true;
  };
  return s.chain === true || tree.ancestors(session).some((id) => chained(id));
};

// The managers owed a note that still have an inbox: live `chain` sessions other than the held one.
const inboxes = (sessions: SessionStore, session: string, owed: readonly string[]): string[] => {
  const tree = treeIndex(sessions);
  return owed.filter((m) => {
    const s = tree.get(m);
    return m !== session && s?.chain === true && s.archived !== true && s.down !== true;
  });
};

// One waking note per manager, carrying the operator's message (clipped like § 5's `operator
// involved`) or "released by operator".
const notes = (managers: readonly string[], said: string | null): Draft[] => {
  const text = said === null ? 'released by operator' : 'the operator is done with it';
  const operator = said === null ? {} : { operator: entryText.short(said, 100) };
  return managers.map((manager) => ({
    manager,
    kind: 'note',
    waking: true,
    text: `operator hold ended: ${text}; you may act on it again`,
    ...operator,
  }));
};

export const holdScope: {
  starts: typeof starts;
  stands: typeof stands;
  inboxes: typeof inboxes;
  notes: typeof notes;
} = { starts, stands, inboxes, notes };
