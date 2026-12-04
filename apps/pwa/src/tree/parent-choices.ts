import type { SessionSummary } from '@flux/protocol';

// The managers a session may be put under (ADR 0042 §§ 1, 17), for a tree row's "Report to…"
// and the create form's parent picker. The box checks every rule again; this only keeps the list
// to what it would accept, so a pick is not a refusal:
// - a parent is a live `chain` manager: not archived, not down;
// - with room: fewer than 8 children that are not archived;
// - a `chain` session (a general, an orphaned general, a `chain` Agent being opened) goes only
//   under the field marshal, since managers sit at depth 0 or 1 and there is one root;
// - anything else goes under any of them: the field marshal, a general, an orphaned general;
// - never under itself, the parent it already has, or anything beneath it: an unarchived old
//   field marshal comes back flat with its orphans still pointing at it, and going under one
//   of them would be a cycle.
// The field marshal itself, and a general already under it, get nothing.
//
// A plain 0025 manager is a `manager` Agent, which the summary does not say, so its row lists
// the generals too; the box refuses those, and placing it under the field marshal makes it a
// general.

// What is being placed: an existing session, or one about to be created (no `session`).
export interface Placing {
  session?: string;
  parent?: string;
  chain: boolean;
}

const maxChildren = 8;

const live = (s: SessionSummary): boolean => s.archived !== true;
const marshal = (s: SessionSummary): boolean => s.parent === undefined;

// Whether `placed` is `s` or one of its ancestors; a cycle in the links ends the walk.
const under = (
  byId: ReadonlyMap<string, SessionSummary>,
  s: SessionSummary,
  placed: string,
): boolean => {
  const seen = new Set<string>();
  for (let at: SessionSummary | undefined = s; at !== undefined; at = byId.get(at.parent ?? '')) {
    if (at.session === placed) return true;
    if (seen.has(at.session)) return false;
    seen.add(at.session);
  }
  return false;
};

export const parentChoices = (
  sessions: readonly SessionSummary[],
  placing: Placing,
): SessionSummary[] => {
  const byId = new Map(sessions.map((s) => [s.session, s] as const));
  const placed = placing.session;
  const children = (manager: string): number =>
    sessions.filter((s) => live(s) && s.parent === manager).length;
  return sessions.filter(
    (s) =>
      live(s) &&
      s.chain === true &&
      s.down !== true &&
      s.session !== placing.parent &&
      (placed === undefined || !under(byId, s, placed)) &&
      (!placing.chain || marshal(s)) &&
      children(s.session) < maxChildren,
  );
};
