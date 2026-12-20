import type { SessionSummary } from '@flux/protocol';

// The managers a session may be put under (ADR 0042 §§ 1, 17, with ADR 0063 § 1's tiers), for a
// tree row's "Report to…" and the create form's parent picker. The box checks every rule again;
// this only keeps the list to what it would accept, so a pick is not a refusal:
// - a parent is a live `chain` manager: not archived, not down;
// - a `chain` session (a Lead, an orphaned Lead, a `chain` Agent being opened) goes only under the
//   Director, which opens Leads only; so does a plain 0025 manager (the caller passes `chain` for
//   it), which the move makes a Lead;
// - anything else is a Builder and goes only under a Lead (an orphaned one too), never the
//   Director itself;
// - with room: fewer than 8 live children of the same tier, so a v1.8.0 Builder left under the
//   Director holds no Lead's place;
// - never under itself, the parent it already has, or anything beneath it, which would be a
//   cycle (the box refuses one; the links are walked with a guard all the same).
// The Director itself, and a Lead already under it, get nothing.

// What is being placed: an existing session, or one about to be created (no `session`).
export interface Placing {
  session?: string;
  parent?: string;
  chain: boolean;
}

const maxChildren = 8;

const live = (s: SessionSummary): boolean => s.archived !== true;
const director = (s: SessionSummary): boolean => s.parent === undefined;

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
    sessions.filter((s) => live(s) && s.parent === manager && (s.chain === true) === placing.chain)
      .length;
  return sessions.filter(
    (s) =>
      live(s) &&
      s.chain === true &&
      s.down !== true &&
      s.session !== placing.parent &&
      (placed === undefined || !under(byId, s, placed)) &&
      placing.chain === director(s) &&
      children(s.session) < maxChildren,
  );
};
