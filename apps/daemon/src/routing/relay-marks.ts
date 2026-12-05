import type { EventPayloads } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { RoutingMarks } from './create-routing-marks.ts';
import type { InboxEntry } from './inbox-entry.ts';
import { routePlan } from './route-plan.ts';

// § 13's relays (ADR 0042): when a field marshal turn with `operator` provenance sends to session
// X, its next wake turn that carries an entry from X's subtree is `operator`-involved, so an
// answer the operator asked for always comes back to them. The send marks X (`relayed_by` in
// `routing_marks`, kept across a restart); the wake turn that carries it spends the mark.

// A manager the phone hears from itself: a `chain` session with no live `chain` ancestor, the
// field marshal or an orphan (§ 15).
const top = (tree: TreeIndex, session: string): boolean =>
  tree.get(session)?.chain === true && routePlan.nearestLive(tree, session) === null;

// A top manager's send (its `manager.acted`), from a turn whose sources are `sources`.
const sent = (
  marks: RoutingMarks,
  tree: TreeIndex,
  acted: EventPayloads['manager.acted'],
  sources: readonly string[] | null,
): void => {
  if (acted.action !== 'send' || sources?.includes('operator') !== true) return;
  if (top(tree, acted.actor)) marks.setRelay(acted.target, acted.actor);
};

// Whether a wake of `manager` carrying `entries` relays: an entry's child, or one of its
// ancestors, was sent to from `manager`'s operator turn. Those marks are spent.
const carried = (
  marks: RoutingMarks,
  tree: TreeIndex,
  manager: string,
  entries: readonly InboxEntry[],
): boolean => {
  const near = entries.flatMap((e) => [e.child, ...tree.ancestors(e.child)]);
  const relayed = new Set(near.filter((id) => marks.relayOf(id) === manager));
  for (const id of relayed) marks.setRelay(id, null);
  return relayed.size > 0;
};

// The session and its live descendants.
const subtree = (tree: TreeIndex, session: string): string[] => [
  session,
  ...tree.liveChildren(session).flatMap((c) => subtree(tree, c.session)),
];

// The ancestors `id` will have once `session`, at or above it, moves under `parent`.
const ancestorsAfter = (tree: TreeIndex, id: string, session: string, parent: string | null) => {
  const old = tree.ancestors(id);
  const kept = id === session ? [] : old.slice(0, old.indexOf(session) + 1);
  return parent === null ? kept : [...kept, parent, ...tree.ancestors(parent)];
};

// `session` is about to move under `parent` (null: detached). A mark on it or below it stays only
// while the relaying manager will still be an ancestor of the marked session, so a no-op move, a
// re-parent within that manager's subtree, or a move of that manager itself keeps it.
const moved = (marks: RoutingMarks, tree: TreeIndex, session: string, parent: string | null) => {
  for (const id of subtree(tree, session)) {
    const by = marks.relayOf(id);
    if (by !== null && !ancestorsAfter(tree, id, session, parent).includes(by)) {
      marks.setRelay(id, null);
    }
  }
};

export const relayMarks: {
  top: typeof top;
  sent: typeof sent;
  carried: typeof carried;
  moved: typeof moved;
} = { top, sent, carried, moved };
