import type { SessionSummary } from '@flux/protocol';

import { tiers } from '../tree/tiers.ts';
import type { TreeIndex } from '../tree/tree-index.ts';
import { treeIndex } from '../tree/tree-index.ts';
import type { UnchainPlan } from '../tree/unchain.ts';
import { overrideNotes } from './override-notes.ts';
import type { OverrideOptions } from './override-parts.ts';
import { overrideParts } from './override-parts.ts';
import { relayMarks } from './relay-marks.ts';
import { releasedAsks } from './released-asks.ts';
import { routePlan } from './route-plan.ts';

// The operator's override (ADR 0042 § 15) as it reaches the inboxes and the tree: an archive, and
// a detach or re-parent. Only with the chain gate open (the router's check): with it closed no
// session is in a tree and nothing here runs.

const { routed, unrouted, dropAbout, escalate } = overrideParts;
const { leaving } = overrideNotes;

const open = ['queued', 'in_flight'] as const;

// A `chain` manager with no live ancestor to take its inbox (the field marshal, or an orphaned
// general): its entries go to the phone as `parent_down`, except a `context-high` entry, which is
// dropped and its session re-armed instead (§ 20). Returns the sessions re-armed, so a captain
// then sent to Unassigned is not lowered twice; the asks escalated go into `told`, so it is not
// pushed their asks again.
const parentDown = (o: OverrideOptions, manager: string, told: Set<string>): Set<string> => {
  const rearmed = new Set<string>();
  for (const entry of o.inbox.entries(manager, open)) {
    if (entry.kind !== 'context-high') {
      escalate(o, entry, 'parent_down');
      if (entry.askId !== null) told.add(entry.askId);
      continue;
    }
    o.inbox.drop(manager, entry.id);
    if (!rearmed.has(entry.child)) unrouted(o, entry.child);
    rearmed.add(entry.child);
  }
  return rearmed;
};

// A captain of an archived manager goes to the heir while its tier allows it there and there is
// room (tree/tiers.ts: since ADR 0063 § 1 a Lead's heir is the Director, which takes no Builder,
// so in a tree built under the tiers it never does), with a note that logs the
// move as `routed`; else to Unassigned, its entries dropped (its open asks to the phone), the heir
// told in a note that names it and carries what was dropped, so no report is lost unread, and it
// unrouted from then (§ 20), unless `done.rearmed` says that was done already, and it keeps the
// archived manager for its "was under X" hint; its relay mark goes.
const placeChild = (
  o: OverrideOptions,
  child: SessionSummary,
  heir: string | null,
  was: SessionSummary,
  done: { rearmed: ReadonlySet<string>; told: Set<string> },
): void => {
  if (heir !== null && tiers.fits(treeIndex(o.sessions), heir, child)) {
    o.sessions.setParent(child.session, heir);
    const note = {
      manager: heir,
      kind: 'note',
      waking: false,
      text: `now reports to you (was under ${was.title})`,
    };
    o.write(child.session, { copies: [], notes: [note] });
    return;
  }
  const dropped = dropAbout(o, child.session);
  releasedAsks(o, child.session, dropped, done.told);
  if (heir !== null) {
    const words = `${child.title} goes to Unassigned (was under ${was.title})`;
    const note = {
      manager: heir,
      kind: 'note',
      waking: false,
      text: overrideNotes.dropped(words, dropped),
    };
    o.write(child.session, { copies: [], notes: [note] });
  }
  o.marks.setRelay(child.session, null);
  o.sessions.clearParent(child.session, was.session);
  if (!done.rearmed.has(child.session)) unrouted(o, child.session);
};

// Who archived it, for the notes (friction Mac 4): the operator, or the manager that closed it,
// named by its title, or "you" to that manager itself.
const archivedBy = (tree: TreeIndex, by: string | undefined, to: string | null): string => {
  if (by === undefined) return 'archived by the operator';
  if (by === to) return 'archived by you';
  return `archived by ${tree.get(by)?.title ?? by}`;
};

// The session was just archived (still in the tree, its `archived` set), by the operator or by
// the manager `by`. A captain leaves with a note. A manager's entries about it are dropped with a
// note; its inbox moves to the next live ancestor, or goes to the phone with none. A general's
// children are placed in creation order (placeChild), so under the tiers they go to Unassigned;
// the field marshal's generals become orphans and keep their captains.
const archived = (o: OverrideOptions, session: string, by?: string): void => {
  const tree = treeIndex(o.sessions);
  const record = tree.get(session);
  const heir = routePlan.nearestLive(tree, session);
  const words = archivedBy(tree, by, heir);
  if (record?.chain !== true) {
    leaving(o, tree, session, words);
    return;
  }
  const told = new Set<string>();
  const rearmed = heir === null ? parentDown(o, session, told) : new Set<string>();
  if (heir !== null) {
    const text = overrideNotes.dropped(`${words}; its inbox moves to you`, dropAbout(o, session));
    o.write(session, { copies: [], notes: [{ manager: heir, kind: 'note', waking: false, text }] });
    o.inbox.move(session, heir);
  }
  const marshal = record.parent === undefined;
  const children = tree
    .liveChildren(session)
    .toSorted((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  for (const child of children) {
    if (!(marshal && child.chain === true)) placeChild(o, child, heir, record, { rearmed, told });
  }
};

// Before the operator detaches `session` (`parent` null) or re-parents it: a relay mark on it or
// below it goes unless the new parent is still in the relaying manager's subtree (§ 13). A detach
// drops the entries about it with a note, its open asks to the phone (§ 15); a re-parent to
// another manager drops only its undelivered `context-high` entry, re-armed (§ 20), since it
// stays routed and its next crossing makes an entry for the new manager.
const detaching = (o: OverrideOptions, session: string, parent: string | null): void => {
  const tree = treeIndex(o.sessions);
  relayMarks.moved(o.marks, tree, session, parent);
  if (parent === null) {
    releasedAsks(o, session, leaving(o, tree, session, 'detached by the operator'), new Set());
    return;
  }
  if (!routed(tree, session) || tree.get(session)?.parent === parent) return;
  if (dropAbout(o, session, 'context-high').length > 0) {
    unrouted(o, session);
  }
};

// `sessions.setChain` off took a manager from its live parent: that parent is told, as `leaving`
// tells a manager of a detach.
const noteParent = (o: OverrideOptions, tree: TreeIndex, manager: string, text: string) => {
  const parent = tree.get(manager)?.parent;
  if (parent === undefined || routePlan.nearestLive(tree, manager) !== parent) return;
  o.write(manager, { copies: [], notes: [{ manager: parent, kind: 'note', waking: false, text }] });
};

// Before a tree call or an unarchive unchains (tree/unchain.ts): each session it sends to
// Unassigned is detached, its entries dropped (its open asks to the phone, unless escalated just
// before) and, if it was routed, re-armed; every session it touches loses its relay mark; each
// manager losing `chain` leaves its parent, so the entries about it go, and its own open inbox,
// which no `chain` session would own, empties: asks and waking entries to the phone
// (`unchained`), digest dropped.
// With `note` (`sessions.setChain` off) the one the call turned off leaves its live parent a
// note. An unarchive passes none: tree/rejoin-tree.ts has already cleared the parent of a session
// it unchains, or it was a root, so there is no parent left to tell. The rest get none either,
// since the managers that would read them are the ones changing.
const unchaining = (o: OverrideOptions, change: UnchainPlan, note: boolean): void => {
  const tree = treeIndex(o.sessions);
  const told = new Set<string>();
  // First, before the entries about its children are dropped below.
  for (const manager of change.unchained) {
    for (const entry of o.inbox.entries(manager, open)) {
      if (entry.askId !== null) told.add(entry.askId);
      if (entry.kind === 'ask' || entry.waking) escalate(o, entry, 'unchained');
      else o.inbox.drop(manager, entry.id);
    }
  }
  for (const session of [...change.unchained, ...change.unassigned]) {
    o.marks.setRelay(session, null);
  }
  for (const session of change.unassigned) {
    const was = routed(tree, session);
    releasedAsks(o, session, dropAbout(o, session), told);
    if (was) unrouted(o, session);
  }
  for (const manager of change.unchained) {
    const dropped = dropAbout(o, manager);
    if (note && manager === change.unchained[0]) {
      noteParent(
        o,
        tree,
        manager,
        overrideNotes.dropped('chain turned off by the operator', dropped),
      );
    }
  }
};

export const override: {
  archived: typeof archived;
  detaching: typeof detaching;
  unchaining: typeof unchaining;
} = { archived, detaching, unchaining };
