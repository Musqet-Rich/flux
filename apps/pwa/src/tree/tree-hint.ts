import type { SessionSummary } from '@flux/protocol';

// The hint on an Unassigned row (ADR 0042 §§ 1, 15): "was under X" for a session the archive of
// its manager X left with no room (`wasUnder`, from the box), else "not adopted by X" for one a
// manager X made a general here could not adopt (`left`, this device's answer). None once the
// session has a parent again. X is named by its title, archived or not, or by its id when gone.

export const treeHint = (
  sessions: readonly SessionSummary[],
  left: Readonly<Record<string, string>>,
  s: SessionSummary,
): string | null => {
  if (s.parent !== undefined) return null;
  const title = (id: string): string => sessions.find((x) => x.session === id)?.title ?? id;
  if (s.wasUnder !== undefined) return `was under ${title(s.wasUnder)}`;
  const by = left[s.session];
  return by === undefined ? null : `not adopted by ${title(by)}`;
};
