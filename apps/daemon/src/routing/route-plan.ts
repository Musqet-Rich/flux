import type { SessionSummary } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';

// Where an outcome goes (ADR 0042 § 5), pure: the first rule that matches. `self`: a `{self}` turn
// routes nothing. `senders`: each live `chain` manager the provenance names whose reach still
// covers the session, with a digest `note` for the nearest live ancestor when it is not one of
// them. `ancestor`: a turn that is not `operator`-only goes to the nearest live ancestor.
// `operator`: an `operator`-only turn leaves that ancestor a note, and its asks go there too
// (§ 22 R1). `flat`: none of these; the notifier behaves as today. `operator` marks a provenance
// naming the operator (§ 5's `operator involved`); `self` beside another source is ignored (§ 4).

export type PlanKind = 'self' | 'senders' | 'ancestor' | 'operator' | 'flat';

export interface RoutePlan {
  kind: PlanKind;
  // The managers whose inboxes get the outcome; empty for `self` and `flat`.
  targets: string[];
  // The nearest live ancestor owed a digest note, when no sender is that ancestor.
  note: string | null;
  operator: boolean;
}

// Live is neither archived nor `down` (§ 5).
const liveChain = (s: SessionSummary | undefined): boolean =>
  s?.chain === true && s.archived !== true && s.down !== true;

const nearestLive = (tree: TreeIndex, session: string): string | null =>
  tree.ancestors(session).find((id) => liveChain(tree.get(id))) ?? null;

const managersOf = (sources: readonly string[]): string[] =>
  sources.filter((s) => s.startsWith('manager:')).map((s) => s.slice('manager:'.length));

const plan = (
  tree: TreeIndex,
  session: string,
  provenance: readonly string[],
  covers: (manager: string, session: string) => boolean,
): RoutePlan => {
  const none = { targets: [], note: null, operator: false };
  if (provenance.length === 1 && provenance[0] === 'self') return { kind: 'self', ...none };
  const sources = provenance.filter((s) => s !== 'self');
  const operator = sources.includes('operator');
  const ancestor = nearestLive(tree, session);
  const senders = [...new Set(managersOf(sources))].filter(
    (m) => liveChain(tree.get(m)) && covers(m, session),
  );
  if (senders.length > 0) {
    const note = ancestor !== null && !senders.includes(ancestor) ? ancestor : null;
    return { kind: 'senders', targets: senders, note, operator };
  }
  if (ancestor === null) return { kind: 'flat', ...none, operator };
  const operatorOnly = operator && sources.every((s) => s === 'operator');
  const kind = operatorOnly ? 'operator' : 'ancestor';
  return { kind, targets: [ancestor], note: null, operator };
};

export const routePlan: {
  plan: typeof plan;
  nearestLive: typeof nearestLive;
} = { plan, nearestLive };
