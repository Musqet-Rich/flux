import type { TreeIndex } from '../tree/tree-index.ts';
import type { RoutingMarks } from './create-routing-marks.ts';
import type { Drafts } from './route-drafts.ts';
import type { RoutePlan } from './route-plan.ts';
import { reportRepeat } from './report-repeat.ts';
import type { Judge } from './turn-outcome.ts';

// The router's § 19 and § 5 marks (create-routing-marks.ts), read and kept per turn (ADR 0042).
// Repeats: a session's routed question stays pending until a send or answer reaches it from the
// operator or an in-scope manager, or the operator sends to or answers a descendant. Arming: a
// `chain` manager's turn that is not `operator`-only or `self` arms its next `done` note when it
// asked something new, leaves the arm as it was when it only repeated itself, and disarms it when
// it asked nothing.

const clear = (marks: RoutingMarks, session: string): void => {
  if (marks.has(session, 'pending')) marks.set(session, 'pending', false);
};

// A send or answer reached `session`; the operator's reaches every ancestor's question too.
const reached = (marks: RoutingMarks, tree: TreeIndex, session: string, operator: boolean) => {
  clear(marks, session);
  if (operator) for (const id of tree.ancestors(session)) clear(marks, id);
};

// `wakeCarried`: the wake that started the turn carried a new question from below
// (wake-question.ts), so the manager's own question is never buried under its first.
const judge = (
  marks: RoutingMarks,
  tree: TreeIndex,
  session: string,
  f: { completion: boolean; wakeCarried: boolean },
) => {
  const { completion } = f;
  const pending = marks.has(session, 'pending');
  const chainManager = tree.get(session)?.chain === true;
  const repeat: Judge['repeat'] = (question) =>
    reportRepeat.judge({
      question,
      chainManager,
      raisedAt: pending ? 1 : null,
      clearedAt: null,
      wakeCarriedNewQuestion: f.wakeCarried,
    }).repeat;
  return { repeat, completion };
};

const operatorOnly = (provenance: readonly string[]): boolean =>
  provenance.length > 0 && provenance.every((s) => s === 'operator' || s === 'self');

// After a turn's entries are written: a routed new question goes pending (a `chain` manager's even
// with no ancestor, whose question goes to the phone), and a manager's arm follows its turn.
const kept = (
  marks: RoutingMarks,
  tree: TreeIndex,
  session: string,
  f: { plan: RoutePlan; provenance: readonly string[]; drafts: Drafts },
): void => {
  const { plan, drafts } = f;
  const asked = drafts.outcome?.asked ?? null;
  const chain = tree.get(session)?.chain === true;
  if (asked === 'new' && (plan.targets.length > 0 || chain)) marks.set(session, 'pending', true);
  if (drafts.spent === true) marks.set(plan.targets[0] ?? '', 'armed', false);
  if (!chain || operatorOnly(f.provenance) || drafts.outcome === undefined) return;
  if (asked !== 'repeat') marks.set(session, 'armed', asked === 'new');
};

export const routeMarks: {
  reached: typeof reached;
  judge: typeof judge;
  kept: typeof kept;
} = { reached, judge, kept };
