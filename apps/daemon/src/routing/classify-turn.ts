import type { Report } from './parse-report.ts';
import { parseReport } from './parse-report.ts';

// A routed turn's outcome at its end (ADR 0042 §§ 5, 6, 19), pure. The turn is classified by its
// most severe notify: a `blocked`, then an `info` with a new `needs:` (or a trailing question,
// which the daemon treats as one), then a `done`, then an `info`. A § 19 repeat is left out of
// that ranking and only decides the turn when nothing else does, so a question raised early is
// never downgraded by a quieter report after it, and a restated one never re-wakes the chain.
// Within a rank the latest notify decides. The entry carries every notify summary either way.
//
// `waking` is § 6's verdict on the report itself, as amended by ADR 0047; whether a turn produces
// an entry at all (a manager's `stopped` needs a quiet subtree, § 5) is the router's call. When
// unsure, wake.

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
  // The agent paused the turn to compact (`flux_compact`, ADR 0055): a missing report is digest.
  paused?: boolean;
  // The session waits on a PR (a pending background `flux_pr_wait`, ADR 0058 § 5): the wait's own
  // send will wake it, so a missing report is digest too.
  waiting?: boolean;
}

// `none` is a turn with no notify and no trailing question: a missing report.
export type TurnKind = 'blocked' | 'needs' | 'done' | 'info' | 'repeat' | 'none';

export interface TurnClass {
  kind: TurnKind;
  // § 5's `stopped`: idle with no `done` or `blocked`. A `needs:` other than `none` counts as a
  // `blocked`, a repeated one included, and so does a new trailing question; so only a turn whose
  // only question is a repeated trailing one, or that has none at all, is `stopped`.
  stopped: boolean;
  // The turn had a `done`, even if a question outranked it (late completion needs to know).
  hasDone: boolean;
  waking: boolean;
  // The deciding report, parsed; null when it is unparseable or the turn has none.
  report: Report | null;
  // The question the turn carries: the deciding report's `needs:` or the trailing question.
  needs: string | null;
  summaries: string[];
  // Index in `summaries` of the deciding notify; null when a trailing question decided, or none.
  deciding: number | null;
}

interface Candidate {
  kind: TurnKind;
  report: Report | null;
  needs: string | null;
  index: number | null;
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

const candidate = (n: TurnNotify, index: number): Candidate => {
  const report = parseReport(n.summary);
  const needs = report === null || report.needsNone ? null : report.needs;
  return { kind: kindOf(n, report), report, needs, index };
};

const fromTrailing = (t: { text: string; repeat: boolean }): Candidate => ({
  kind: t.repeat ? 'repeat' : 'needs',
  report: null,
  needs: t.text,
  index: null,
});

const quietDone = (f: TurnFacts, report: Report | null): boolean =>
  report !== null &&
  report.needsNone &&
  !f.completion &&
  !f.sends.includes('each') &&
  (f.sends.includes('batch') || f.wake);

const isWaking = (f: TurnFacts, c: Candidate): boolean => {
  if (c.kind === 'done') return !quietDone(f, c.report);
  // Pure progress (a parseable `info` with exactly `needs: none`) is digest from any turn (ADR
  // 0047): a captain still waiting on CI or a review keeps its parent asleep. An unparseable one
  // still wakes, and the idle lane (idle-lane.ts) and late completion still catch a session that
  // stops for good.
  if (c.kind === 'info') return !(c.report !== null && c.report.needsNone);
  // A turn the agent paused to compact reports after it (ADR 0055), and one waiting on a PR is
  // woken by the wait's end (ADR 0058): either's silence wakes no one.
  if (c.kind === 'none') return f.paused !== true && f.waiting !== true;
  return c.kind !== 'repeat';
};

// A new trailing question is treated as a `needs:`, so it counts as a `blocked`; a repeated one
// adds nothing, so a turn whose only question it is stays `stopped` (digest, § 5).
const isStopped = (f: TurnFacts, reported: readonly Candidate[]): boolean =>
  f.notifies.every((n) => n.level === 'info') &&
  reported.every((c) => c.needs === null) &&
  (f.trailing === null || f.trailing.repeat);

export const classifyTurn = (f: TurnFacts): TurnClass => {
  const reported = f.notifies.map((n, i) => candidate(n, i));
  const hasDone = f.notifies.some((n) => n.level === 'done');
  const all = f.trailing === null ? reported : [...reported, fromTrailing(f.trailing)];
  let top: Candidate = { kind: 'none', report: null, needs: null, index: null };
  for (const c of all) if (ranks[c.kind] >= ranks[top.kind]) top = c;
  return {
    kind: top.kind,
    stopped: isStopped(f, reported),
    hasDone,
    waking: isWaking(f, top),
    report: top.report,
    needs: top.needs,
    summaries: f.notifies.map((n) => n.summary),
    deciding: top.index,
  };
};
