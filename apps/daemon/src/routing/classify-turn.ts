import type { Report } from './parse-report.ts';
import { parseReport } from './parse-report.ts';

// A routed turn's outcome at its end (ADR 0042 §§ 5, 6, 19), pure. The turn is classified by its
// most severe notify: a `blocked`, then an `info` with a new `needs:` (or a trailing question,
// which the daemon treats as one), then a `done`, then an `info`. A § 19 repeat is left out of
// that ranking and only decides the turn when nothing else does, so a question raised early is
// never downgraded by a quieter report after it, and a restated one never re-wakes the chain.
// Within a rank the latest notify decides. The entry carries every notify summary either way.
//
// `waking` is § 6's verdict on the report itself; whether a turn produces an entry at all (a
// manager's `stopped` needs a quiet subtree, § 5) is the router's call. When unsure, wake.

export type ReportMode = 'each' | 'batch';

export interface TurnNotify {
  level: 'info' | 'done' | 'blocked';
  summary: string;
  // A § 19 repeat, judged by `reportRepeat` (only a `blocked` or a `needs:` other than `none`).
  repeat: boolean;
}

export interface TurnFacts {
  notifies: readonly TurnNotify[];
  // § 19's trailing question, if `trailingQuestion` found one, and whether it is a repeat.
  trailing: { text: string; repeat: boolean } | null;
  // The `report` mode of each manager send in the turn's provenance; `each` beats `batch`.
  sends: readonly ReportMode[];
  // The provenance includes `wake`: a manager reporting progress to its parent.
  wake: boolean;
  // A `chain` manager's turn that ended with its whole subtree quiet: § 6's structural
  // completion, which makes its `done` waking whatever `needs:` says.
  completion: boolean;
}

// `none` is a turn with no notify and no trailing question: a missing report.
export type TurnKind = 'blocked' | 'needs' | 'done' | 'info' | 'repeat' | 'none';

export interface TurnClass {
  kind: TurnKind;
  // § 5's `stopped`: idle with no `done` or `blocked` (a new `needs:` counts as a `blocked`).
  stopped: boolean;
  waking: boolean;
  // The deciding report, parsed; null when it is unparseable or the turn has none.
  report: Report | null;
  // The question the turn carries: the deciding report's `needs:` or the trailing question.
  needs: string | null;
  summaries: string[];
}

interface Candidate {
  kind: TurnKind;
  report: Report | null;
  needs: string | null;
}

const ranks: Record<TurnKind, number> = {
  blocked: 5,
  needs: 4,
  done: 3,
  info: 2,
  repeat: 1,
  none: 0,
};

const kindOf = (n: TurnNotify, report: Report | null): TurnKind => {
  const asks = n.level === 'blocked' || (report !== null && !report.needsNone);
  if (n.level === 'done') return 'done';
  if (asks && n.repeat) return 'repeat';
  if (n.level === 'blocked') return 'blocked';
  return asks ? 'needs' : 'info';
};

const candidate = (n: TurnNotify): Candidate => {
  const report = parseReport(n.summary);
  const needs = report === null || report.needsNone ? null : report.needs;
  return { kind: kindOf(n, report), report, needs };
};

const fromTrailing = (t: { text: string; repeat: boolean }): Candidate => ({
  kind: t.repeat ? 'repeat' : 'needs',
  report: null,
  needs: t.text,
});

const quietDone = (f: TurnFacts, report: Report | null): boolean =>
  report !== null &&
  report.needsNone &&
  !f.completion &&
  !f.sends.includes('each') &&
  (f.sends.includes('batch') || f.wake);

const isWaking = (f: TurnFacts, c: Candidate): boolean => {
  if (c.kind === 'done') return !quietDone(f, c.report);
  if (c.kind === 'info') return !(f.wake && c.report !== null && c.report.needsNone);
  return c.kind !== 'repeat';
};

export const classifyTurn = (f: TurnFacts): TurnClass => {
  const all = f.notifies.map((n) => candidate(n));
  if (f.trailing !== null) all.push(fromTrailing(f.trailing));
  let top: Candidate = { kind: 'none', report: null, needs: null };
  for (const c of all) if (ranks[c.kind] >= ranks[top.kind]) top = c;
  return {
    kind: top.kind,
    stopped: ranks[top.kind] < ranks.done,
    waking: isWaking(f, top),
    report: top.report,
    needs: top.needs,
    summaries: f.notifies.map((n) => n.summary),
  };
};
