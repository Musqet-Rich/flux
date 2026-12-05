import { trailingQuestion } from '../routing/trailing-question.ts';

// ADR 0042 § 19's report gate, pure: whether a gated turn may end. Since ADR 0055 any notify in
// the turn passes it, whatever its level and whether or not its summary parses, and so does a
// captain's ask: the gate asks only that the turn said something structured, and routing (§ 6,
// ADR 0047) decides what that something wakes. A turn that ends on a trailing question with no ask
// after its last notify and no `needs:` asking anything is blocked too, so the question becomes
// structured. The hook blocks once only (Claude's `stop_hook_active`), so a turn with no report
// that also ends on a question is told both.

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
  // The agent was spawned with flux_ask (ADR 0050; never a `chain` manager), so the captain's
  // texts may point it there.
  ask: boolean;
}

export interface GateVerdict {
  // Absent when the turn may end; otherwise what the agent is told.
  block?: string;
}

// A captain spawned without flux_ask (ADR 0050) is told to raise the question in a blocked notify.
const captainWithoutAsk = {
  reason:
    'Before you stop: end with flux_notify done, or blocked with the question in needs: if you need an answer, as status / needs / next.',
  question:
    'You ended on a question. Put it in needs: of a flux_notify level blocked (status / needs / next), or drop it if it needs no answer.',
};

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

const reported = (f: GateFacts): boolean =>
  f.notifies.length > 0 || (f.role === 'captain' && f.asks.length > 0);

const reasonFor = (f: GateFacts): string =>
  f.role === 'captain' && !f.ask ? captainWithoutAsk.reason : reasons[f.role];

const questionFor = (f: GateFacts): string =>
  f.role === 'captain' && !f.ask ? captainWithoutAsk.question : questions[f.role];

export const gateVerdict = (f: GateFacts): GateVerdict => {
  const last = f.notifies.at(-1)?.seq ?? -1;
  const question = trailingQuestion({
    text: f.tail,
    askAfterLastNotify: f.asks.some((seq) => seq > last),
    notifies: f.notifies,
  });
  if (!reported(f))
    return { block: question === null ? reasonFor(f) : reasonFor(f) + alsoQuestion };
  return question === null ? {} : { block: questionFor(f) };
};
