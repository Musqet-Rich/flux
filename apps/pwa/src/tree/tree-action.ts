import type { TreeRole, TreeRow } from './tree-types.ts';

// The one action a tree row offers (ADR 0042 § 17), both `sessions.release`:
// - `release` on a held row ends the operator hold (§ 5), and on a paused row clears the tripped
//   breaker (§ 11); it names the session.
// - `resume-all` on a manager row the box marks paused since restart lifts the box-wide pause on
//   deliveries (§ 12); it names no session, so the box resumes every one.
// Every other row offers nothing. The chip and the attention are the box's, so the PWA never
// decides a hold itself.

export type TreeAction = 'release' | 'resume-all';

// The `attention` value the box sends for a `chain` manager while deliveries are paused since a
// restart (§ 12).
const pausedSinceRestart = 'paused_since_restart';

const managers: ReadonlySet<TreeRole> = new Set(['marshal', 'general']);

const of = (row: TreeRow): TreeAction | null => {
  if (row.chip === 'held' || row.chip === 'paused') return 'release';
  if (row.session.attention === pausedSinceRestart && managers.has(row.role)) return 'resume-all';
  return null;
};

const label = (action: TreeAction): string => (action === 'release' ? 'Release' : 'Resume all');

export const treeAction = { of, label };
