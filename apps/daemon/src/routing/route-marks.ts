import type { TreeIndex } from '../tree/tree-index.ts';
import type { RoutingMarks } from './create-routing-marks.ts';
import type { Drafts } from './route-drafts.ts';
import type { RoutePlan } from './route-plan.ts';

// The router's § 5 arm (ADR 0042, create-routing-marks.ts), kept per turn: a `chain` manager's
// turn that is not `operator`-only or `self` arms its next `done` note when it asked something
// (a `question`, a `blocked` or a need, ADR 0063 § 5.1), and disarms it when it asked nothing. An
// `operator`-only turn's note below it that wakes spends the arm (route-drafts.ts).

const operatorOnly = (provenance: readonly string[]): boolean =>
  provenance.length > 0 && provenance.every((s) => s === 'operator' || s === 'self');

const kept = (
  marks: RoutingMarks,
  tree: TreeIndex,
  session: string,
  f: { plan: RoutePlan; provenance: readonly string[]; drafts: Drafts },
): void => {
  const { plan, drafts } = f;
  if (drafts.spent === true) marks.set(plan.targets[0] ?? '', 'armed', false);
  const chain = tree.get(session)?.chain === true;
  if (!chain || operatorOnly(f.provenance) || drafts.outcome === undefined) return;
  marks.set(session, 'armed', drafts.outcome.asked === 'new');
};

export const routeMarks: { kept: typeof kept } = { kept };
