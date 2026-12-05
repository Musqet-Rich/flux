import type { SessionSummary } from '@flux/protocol';

import { childCap } from '../tree/child-cap.ts';
import type { TreeIndex } from '../tree/tree-index.ts';
import { treeIndex } from '../tree/tree-index.ts';
import type { UnchainPlan } from '../tree/unchain.ts';
import type { OverrideOptions } from './override-parts.ts';
import { overrideParts } from './override-parts.ts';
import { routePlan } from './route-plan.ts';
import { unrouteContext } from './unroute-context.ts';

// The operator's override (ADR 0042 § 15) as it reaches the inboxes and the tree: an archive, and
// a detach or re-parent. Only with the chain gate open (the router's check): with it closed no
// session is in a tree and nothing here runs.

const { routed, unrouted, dropAbout, leaving, released, escalate } = overrideParts;

const open = ['queued', 'in_flight'] as const;

// A `chain` manager with no live ancestor to take its inbox (the field marshal, or an orphaned
// general): its entries go to the phone as `parent_down`, except a `context-high` entry, which is
// dropped and its session re-armed instead (§ 20). Returns the sessions re-armed, so a captain
// then sent to Unassigned is not lowered twice.
const parentDown = (o: OverrideOptions, manager: string): Set<string> => {
  const rearmed = new Set<string>();
  for (const entry of o.inbox.entries(manager, open)) {
    if (entry.kind !== 'context-high') {
      escalate(o, entry, 'parent_down');
      continue;
    }
    o.inbox.drop(manager, entry.id);
    if (!rearmed.has(entry.child)) unrouted(o, entry.child);
    rearmed.add(entry.child);
  }
  return rearmed;
};

// Whether `heir` has room for `child` (§ 1's cap).
const fits = (tree: TreeIndex, heir: string, child: string): boolean => {
  try {
    childCap(tree, heir, child);
    return true;
  } catch {
    return false;
  }
};

// A captain of an archived manager goes to the heir while it has room, with a note that logs the
// move as `routed`; else to Unassigned, its entries dropped (its open asks to the phone) and it
// unrouted from then (§ 20), unless `rearmed` says that was done already.
const placeChild = (
  o: OverrideOptions,
  child: SessionSummary,
  heir: string | null,
  was: string,
  rearmed: ReadonlySet<string>,
): void => {
  if (heir !== null && fits(treeIndex(o.sessions), heir, child.session)) {
    o.sessions.setParent(child.session, heir);
    const note = {
      manager: heir,
      kind: 'note',
      waking: false,
      text: `now reports to you (was under ${was})`,
    };
    o.write(child.session, { copies: [], notes: [note] });
    return;
  }
  released(o, dropAbout(o, child.session));
  o.sessions.clearParent(child.session);
  if (!rearmed.has(child.session)) unrouted(o, child.session);
};

// The session was just archived (still in the tree, its `archived` set). A captain leaves with a
// note. A manager's entries about it are dropped with a note; its inbox moves to the next live
// ancestor, or goes to the phone with none. A general's children follow its inbox in creation
// order; the field marshal's generals become orphans and keep their captains.
const archived = (o: OverrideOptions, session: string): void => {
  const tree = treeIndex(o.sessions);
  const record = tree.get(session);
  if (record?.chain !== true) {
    leaving(o, tree, session, 'archived by the operator');
    return;
  }
  const heir = routePlan.nearestLive(tree, session);
  const rearmed = heir === null ? parentDown(o, session) : new Set<string>();
  if (heir !== null) {
    const dropped = dropAbout(o, session).length;
    const what = dropped === 0 ? '' : `; ${String(dropped)} undelivered entries about it dropped`;
    const text = `archived by the operator; its inbox and sessions move to you${what}`;
    o.write(session, { copies: [], notes: [{ manager: heir, kind: 'note', waking: false, text }] });
    o.inbox.move(session, heir);
  }
  const marshal = record.parent === undefined;
  const children = tree
    .liveChildren(session)
    .toSorted((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  for (const child of children) {
    if (!(marshal && child.chain === true)) placeChild(o, child, heir, record.title, rearmed);
  }
};

// Before the operator detaches `session` (`parent` null) or re-parents it: a detach drops the
// entries about it with a note, its open asks to the phone (§ 15); a re-parent to another manager drops only its undelivered
// `context-high` entry, re-armed (§ 20), since it stays routed and its next crossing makes an
// entry for the new manager.
const detaching = (o: OverrideOptions, session: string, parent: string | null): void => {
  const tree = treeIndex(o.sessions);
  if (parent === null) {
    released(o, leaving(o, tree, session, 'detached by the operator'));
    return;
  }
  if (!routed(tree, session) || tree.get(session)?.parent === parent) return;
  if (dropAbout(o, session, 'context-high').length > 0) {
    unrouted(o, session);
  }
};

// `sessions.setChain` off took a manager from its live parent: that parent is told, as `leaving`
// tells a manager of a detach.
const noteParent = (o: OverrideOptions, tree: TreeIndex, manager: string, dropped: number) => {
  const parent = tree.get(manager)?.parent;
  if (parent === undefined || routePlan.nearestLive(tree, manager) !== parent) return;
  const what = dropped === 0 ? '' : `; ${String(dropped)} undelivered entries about it dropped`;
  const text = `chain turned off by the operator${what}`;
  o.write(manager, { copies: [], notes: [{ manager: parent, kind: 'note', waking: false, text }] });
};

// Before a tree call or an unarchive unchains (tree/unchain.ts): each session it sends to
// Unassigned is detached, its entries dropped (its open asks to the phone) and, if it was routed,
// re-armed; each manager losing
// `chain` leaves its parent, so the entries about it go, and its own open inbox, which no `chain`
// session would own, empties: asks and waking entries to the phone (`unchained`), digest dropped.
// With `note` (`sessions.setChain` off, not an unarchive, whose tree still shows the parent it is
// about to leave) the one the call turned off leaves its live parent a note; the rest get none,
// since the managers that would read them are the ones changing.
const unchaining = (o: OverrideOptions, change: UnchainPlan, note: boolean): void => {
  const tree = treeIndex(o.sessions);
  // First, before the entries about its children are dropped below.
  for (const manager of change.unchained) {
    for (const entry of o.inbox.entries(manager, open)) {
      if (!(entry.kind === 'ask' || entry.waking)) o.inbox.drop(manager, entry.id);
      else if (escalate(o, entry, 'unchained') && entry.kind === 'context-high') {
        // Counted as told, as `routing: off` counts it (routing-off.ts).
        unrouteContext.pushed(o.sessions, entry.child);
      }
    }
  }
  for (const session of change.unassigned) {
    const was = routed(tree, session);
    released(o, dropAbout(o, session));
    if (was) unrouted(o, session);
  }
  for (const manager of change.unchained) {
    const dropped = dropAbout(o, manager).length;
    if (note && manager === change.unchained[0]) noteParent(o, tree, manager, dropped);
  }
};

export const override: {
  archived: typeof archived;
  detaching: typeof detaching;
  unchaining: typeof unchaining;
} = { archived, detaching, unchaining };
