import { treeChip } from './tree-chip.ts';
import type {
  SessionTree,
  TreeBranch,
  TreeRole,
  TreeRow,
  TreeSession,
  TreeView,
} from './tree-types.ts';

// The session tree (ADR 0042 § 17), pure over the session list and the device's view of it.
//
// - Archived sessions are left out: they stay on the archived screen.
// - Rows keep a stable creation order, siblings included, so nothing moves under the thumb.
// - The Director (the non-archived `chain` manager with no parent) heads the tree and is
//   Home. Its Leads and Builders nest beneath it.
// - Everything else sits under Unassigned, in the same order. A `chain` session that is not in
//   the tree (an orphaned Lead, whose parent is archived or gone, § 15) heads its own branch
//   there, its Builders nested beneath. Every other session is a flat row, a child whose parent
//   is archived included (§ 15). A second parentless `chain` manager, which the box refuses,
//   is read as an orphaned Lead rather than a second Home.
// - A row's role (Director, Lead or Builder, ADR 0063 § 1) is its place in this tree, not the
//   box's `tier`, so its name always matches where it is drawn; the two differ only on shapes
//   the box no longer makes (a second parentless `chain` manager, a plain manager placed under
//   one by v1.8).
// - A Lead folds when the operator folds it, showing what is beneath as counts, unless a
//   "needs you" is beneath, which keeps its branch open.
//
// The box refuses cycles and links to non-managers; the tree still terminates on them, a link
// to a session that is not a live `chain` manager counting as no link, and a cycle heading its
// own branch under Unassigned at its earliest session.

interface TreeNode {
  session: TreeSession;
  role: TreeRole;
  depth: number;
  kids: TreeNode[];
}

interface Walk {
  children: Map<string, TreeSession[]>;
  placed: Set<string>;
}

// `createdAt` is absent from a daemon older than the field; the id alone still keeps rows put.
const byCreation = (a: TreeSession, b: TreeSession): number =>
  (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.session.localeCompare(b.session);

const grow = (session: TreeSession, role: TreeRole, depth: number, walk: Walk): TreeNode => {
  walk.placed.add(session.session);
  const kids: TreeNode[] = [];
  for (const child of walk.children.get(session.session) ?? []) {
    if (walk.placed.has(child.session)) continue;
    kids.push(grow(child, child.chain === true ? 'lead' : 'builder', depth + 1, walk));
  }
  return { session, role, depth, kids };
};

const below = (node: TreeNode): TreeSession[] =>
  node.kids.flatMap((kid) => [kid.session, ...below(kid)]);

const chipOf = (session: TreeSession, view: TreeView): string =>
  treeChip.of(session, view.attentionCapable ?? false);

const fold = (node: TreeNode, view: TreeView): TreeBranch => {
  const chips = below(node).map((session) => chipOf(session, view));
  const counts = treeChip.count(chips);
  const chosen = view.folded.has(node.session.session);
  const forced = chosen && chips.includes(treeChip.needsYou);
  return { folded: chosen && !forced, forced, counts, summary: treeChip.summary(counts) };
};

// What arrived since the operator last saw the session; a session not seen yet counts as read,
// as on today's tabs. Counted up to the last unread-eligible seq, so audit rows after it don't.
const unread = (session: TreeSession, view: TreeView): number => {
  const seen = view.seen(session.session);
  const upTo = session.unreadSeq ?? session.lastSeq;
  return seen === undefined || upTo <= seen ? 0 : upTo - seen;
};

const emit = (node: TreeNode, view: TreeView, out: TreeRow[]): TreeRow[] => {
  const branch = node.role === 'lead' ? fold(node, view) : null;
  out.push({
    session: node.session,
    role: node.role,
    depth: node.depth,
    chip: chipOf(node.session, view),
    status: node.session.lastStatus ?? null,
    unread: unread(node.session, view),
    branch,
  });
  if (branch?.folded !== true) for (const kid of node.kids) emit(kid, view, out);
  return out;
};

const head = (session: TreeSession, walk: Walk): TreeNode =>
  grow(session, session.chain === true ? 'lead' : 'flat', 0, walk);

export const buildSessionTree = (sessions: readonly TreeSession[], view: TreeView): SessionTree => {
  const live = sessions.filter((s) => s.archived !== true).toSorted(byCreation);
  const managers = new Set(live.filter((s) => s.chain === true).map((s) => s.session));
  const linked = (s: TreeSession): boolean => s.parent !== undefined && managers.has(s.parent);
  const children = new Map<string, TreeSession[]>();
  for (const s of live) {
    if (s.parent === undefined || !linked(s)) continue;
    const list = children.get(s.parent);
    if (list === undefined) children.set(s.parent, [s]);
    else list.push(s);
  }
  const walk: Walk = { children, placed: new Set() };
  const director = live.find((s) => s.chain === true && s.parent === undefined);
  const tree = director === undefined ? null : grow(director, 'director', 0, walk);
  const heads: TreeNode[] = [];
  for (const s of live) if (!walk.placed.has(s.session) && !linked(s)) heads.push(head(s, walk));
  for (const s of live) if (!walk.placed.has(s.session)) heads.push(head(s, walk));
  const unassigned: TreeRow[] = [];
  for (const node of heads.toSorted((a, b) => byCreation(a.session, b.session))) {
    emit(node, view, unassigned);
  }
  return {
    home: director?.session ?? null,
    rows: tree === null ? [] : emit(tree, view, []),
    unassigned,
    heading: managers.size > 0 && unassigned.length > 0,
    needsYou: live.filter((s) => chipOf(s, view) === treeChip.needsYou).length,
    unread: live.filter((s) => unread(s, view) > 0).length,
  };
};
