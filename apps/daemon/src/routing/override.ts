import type { SessionSummary } from '@flux/protocol';

import { childCap } from '../tree/child-cap.ts';
import type { TreeIndex } from '../tree/tree-index.ts';
import { treeIndex } from '../tree/tree-index.ts';
import type { OverrideOptions } from './override-parts.ts';
import { overrideParts } from './override-parts.ts';
import { routePlan } from './route-plan.ts';

// The operator's override (ADR 0042 § 15) as it reaches the inboxes and the tree: an archive, and
// a detach or re-parent. Only with the chain gate open (the router's check): with it closed no
// session is in a tree and nothing here runs.

const { routed, unrouted, dropAbout, leaving, escalate } = overrideParts;

// A `chain` manager with no live ancestor to take its inbox (the field marshal, or an orphaned
// general): its entries go to the phone as `parent_down`, except a `context-high` entry, which is
// dropped instead (§ 20). Only a captain has one, and it goes to Unassigned, re-armed there.
const parentDown = (o: OverrideOptions, manager: string): void => {
  for (const entry of o.inbox.entries(manager, ['queued', 'in_flight'])) {
    if (entry.kind !== 'context-high') {
      escalate(o, entry, 'parent_down');
      continue;
    }
    o.inbox.drop(manager, entry.id);
  }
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

// A child of an archived manager. A captain goes to the heir while it has room, with a note that
// logs the move as `routed`; else to Unassigned, its entries dropped (§ 20), unrouted from then. A
// general stays an orphan (its parent still the archived one) when the heir can't take it, since
// with no parent it would be a second root.
const placeChild = (
  o: OverrideOptions,
  child: SessionSummary,
  heir: string | null,
  was: string,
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
  if (child.chain === true) return;
  dropAbout(o, child.session);
  o.sessions.clearParent(child.session);
  unrouted(o, child.session);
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
  if (heir === null) parentDown(o, session);
  else {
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
    if (!(marshal && child.chain === true)) placeChild(o, child, heir, record.title);
  }
};

// Before the operator detaches `session` (`parent` null) or re-parents it: a detach drops the
// entries about it with a note (§ 15); a re-parent to another manager drops only its undelivered
// `context-high` entry, re-armed (§ 20), since it stays routed and its next crossing makes an
// entry for the new manager.
const detaching = (o: OverrideOptions, session: string, parent: string | null): void => {
  const tree = treeIndex(o.sessions);
  if (parent === null) {
    leaving(o, tree, session, 'detached by the operator');
    return;
  }
  if (!routed(tree, session) || tree.get(session)?.parent === parent) return;
  if (dropAbout(o, session, 'context-high').length > 0) {
    unrouted(o, session);
  }
};

export const override: { archived: typeof archived; detaching: typeof detaching } = {
  archived,
  detaching,
};
