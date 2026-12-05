import type { SessionStore } from '../create-session-store.ts';
import { entryText } from '../routing/entry-text.ts';
import type { Draft } from '../routing/route-drafts.ts';
import { routePlan } from '../routing/route-plan.ts';
import { treeIndex } from '../tree/tree-index.ts';

// What an operator hold (ADR 0042 § 5) reads of the tree, pure over the stores: where a hold may
// exist, which managers its end can note, and the end's notes.

// A hold exists only on a non-archived session that is `chain` or has a live `chain` ancestor;
// one that stops being so (detached, its last `chain` ancestor gone) is dropped.
const qualifies = (sessions: SessionStore, session: string): boolean => {
  const tree = treeIndex(sessions);
  const s = tree.get(session);
  if (s === undefined || s.archived === true) return false;
  return s.chain === true || routePlan.nearestLive(tree, session) !== null;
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
  qualifies: typeof qualifies;
  inboxes: typeof inboxes;
  notes: typeof notes;
} = { qualifies, inboxes, notes };
