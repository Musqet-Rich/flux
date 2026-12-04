import { parseReport } from '../routing/parse-report.ts';
import { trailingQuestion } from '../routing/trailing-question.ts';

// ADR 0042 § 19's report gate, pure: whether a gated turn may end. A captain passes on a `done`, a
// `blocked`, an ask, or an `info` whose `needs:` is not `none` (and, with a background task open,
// on any parseable `info`); a manager on a `done`, a `blocked` or a parseable `info`. Any passing
// notify in the turn passes it, so the closing line after the last tool call costs nothing. A turn
// that ends on a trailing question with no ask after its last notify and no `needs:` asking
// anything is blocked too, so the question becomes structured. The hook blocks once only (Claude's
// `stop_hook_active`), so a turn with no report that also ends on a question is told both.

export type GateRole = 'captain' | 'manager';

export interface GateNotify {
  seq: number;
  level: 'info' | 'done' | 'blocked';
  summary: string;
}

export interface GateFacts {
  role: GateRole;
  // The turn's own notifies and the seqs of its asks, oldest first.
  notifies: readonly GateNotify[];
  asks: readonly number[];
  // The assistant text after the turn's last notify (the whole reply when it has none).
  tail: string;
  // The agent has a background task open (the hook's `background_tasks`).
  background: boolean;
}

export interface GateVerdict {
  // Absent when the turn may end; otherwise what the agent is told.
  block?: string;
}

const reasons: Record<GateRole, string> = {
  captain:
    'Before you stop: if you need an answer, use flux_ask; otherwise end with flux_notify done, or blocked if you cannot continue, as status / needs / next.',
  manager:
    'Before you stop: end with flux_notify info as status / needs: none / next if nothing is needed; use blocked, or put the question in needs:, only when a human must decide.',
};

const questions: Record<GateRole, string> = {
  captain:
    'You ended on a question. Prefer flux_ask, which has last call; otherwise put the question in needs: of a flux_notify (status / needs / next), or drop it if it needs no answer.',
  manager:
    'You ended on a question. Put it in needs: of a flux_notify (status / needs / next), or drop it if it needs no answer.',
};

const alsoQuestion = ' Put any question you ended on in needs:.';

const passes = (role: GateRole, background: boolean, n: GateNotify): boolean => {
  if (n.level !== 'info') return true;
  const report = parseReport(n.summary);
  if (report === null) return false;
  return role === 'manager' || background || !report.needsNone;
};

const reported = (f: GateFacts): boolean =>
  (f.role === 'captain' && f.asks.length > 0) ||
  f.notifies.some((n) => passes(f.role, f.background, n));

export const gateVerdict = (f: GateFacts): GateVerdict => {
  const last = f.notifies.at(-1)?.seq ?? -1;
  const question = trailingQuestion({
    text: f.tail,
    askAfterLastNotify: f.asks.some((seq) => seq > last),
    notifies: f.notifies,
  });
  if (!reported(f))
    return { block: question === null ? reasons[f.role] : reasons[f.role] + alsoQuestion };
  return question === null ? {} : { block: questions[f.role] };
};
