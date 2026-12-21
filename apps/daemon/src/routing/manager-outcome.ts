import { entryText } from './entry-text.ts';
import type { TurnOutcome } from './turn-outcome.ts';
import type { TurnTally } from './turn-tally.ts';

// A `chain` manager's own turn (ADR 0042 §§ 5, 6, 19), pure: what its parent gets. A manager is
// idle between wakes while its subtree works, so a turn with no `done` or `blocked` is a `stopped`
// only when it leaves the campaign stalled: its subtree quiet and nothing due in its own inbox. The
// exception is a gated turn (no `operator` in it) with no real report (turn-outcome.ts): always a
// `stopped`. A `wake` turn's passing `info` stays digest progress while work goes on;
// any other passing `info` from a busy manager routes nothing. A `done` is § 6's (classify-turn.ts,
// waking when `completion`), and so is anything with a question.

export interface ManagerFacts {
  // No descendant running or asking, and no descendant manager with a waking entry queued (§ 4).
  subtreeQuiet: boolean;
  // Nothing due in the manager's own inbox: no waking entry queued or in flight, no digest in
  // flight, no digest flush due (§ 6).
  nothingDue: boolean;
  // The turn has no `operator` provenance, so § 19's report gate applied to it.
  gated: boolean;
  // The manager waits on a PR (ADR 0058 § 5): its quiet-subtree `stopped` is digest, since the
  // wait's own send will wake it.
  waiting?: boolean;
}

// `wake`: the turn's provenance includes `wake`, so a passing `info` is the manager's progress.
const of = (o: TurnOutcome, t: TurnTally, m: ManagerFacts, wake: boolean): TurnOutcome | null => {
  if (o.kind === 'crashed' || !o.stopped) return o;
  if (m.gated && !o.reported) return o;
  if (m.subtreeQuiet && m.nothingDue) {
    const text = entryText.stopped(
      t.reply?.text ?? '',
      t.notifies.map((n) => n.summary),
    );
    // A `stopped` asks nothing (classify-turn.ts), so it wakes, but not while it waits on a PR,
    // whose own send will wake it.
    return { ...o, kind: 'stopped', waking: m.waiting !== true, text };
  }
  return o.kind === 'info' && wake ? o : null;
};

export const managerOutcome: { of: typeof of } = { of };
