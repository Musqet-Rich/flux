import type { TreeRole } from './tree-types.ts';

// The one action a tree row offers from its chip (ADR 0042 § 17), both `sessions.release`:
// - `release` on a held row ends the operator hold (§ 5), and on a paused row clears the tripped
//   breaker (§ 11); it names the session.
// - `resume-all` on a manager row showing "paused since restart" lifts the box-wide pause on
//   deliveries (§ 12); it names no session, so the box resumes every one.
// Every other row offers nothing. The chip is the box's, so the PWA never decides a hold itself.

export type TreeAction = 'release' | 'resume-all';

const managers: ReadonlySet<TreeRole> = new Set(['marshal', 'general']);

const of = (chip: string, role: TreeRole): TreeAction | null => {
  if (chip === 'held' || chip === 'paused') return 'release';
  if (chip === 'paused-since-restart' && managers.has(role)) return 'resume-all';
  return null;
};

const label = (action: TreeAction): string => (action === 'release' ? 'Release' : 'Resume all');

export const treeAction = { of, label };
