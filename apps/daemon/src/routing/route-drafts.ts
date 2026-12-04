import type { EventPayloads } from '@flux/protocol';

import type { ReportMode } from './classify-turn.ts';
import { entryText } from './entry-text.ts';
import type { NewEntry } from './inbox-entry.ts';
import type { RoutePlan } from './route-plan.ts';
import { turnOutcome } from './turn-outcome.ts';
import type { TurnTally } from './turn-tally.ts';

// The entries an outcome becomes (ADR 0042 § 5), pure: `copies` share one id and name each other
// (`also`), `notes` get their own. The router (route-parts.ts) assigns the ids and writes them.

export type Draft = Omit<NewEntry, 'id' | 'child'>;

export interface Drafts {
  copies: Draft[];
  notes: Draft[];
}

export interface TurnFacts {
  plan: RoutePlan;
  tally: TurnTally;
  provenance: readonly string[];
  crash: boolean;
  modeOf: (manager: string) => ReportMode;
  // The operator's message, clipped, for § 5's `operator involved`.
  message: string;
}

type Extra = Pick<Draft, 'replySeq' | 'operator' | 'askId'>;

const none: Drafts = { copies: [], notes: [] };

const others = (targets: readonly string[], manager: string) => {
  const also = targets.filter((m) => m !== manager);
  return also.length === 0 ? {} : { also };
};

const noteOf = (manager: string, waking: boolean, words: string, line: string, extra: Extra) => ({
  manager,
  kind: 'note',
  waking,
  text: entryText.prefixed(words, line),
  ...extra,
});

// The nearest live ancestor's digest note when the outcome went to other managers.
const sideNote = (plan: RoutePlan, kind: string, line: string, extra: Extra): Draft[] =>
  plan.note === null
    ? []
    : [noteOf(plan.note, false, `${kind}, sent to ${plan.targets.join(', ')}`, line, extra)];

const turn = (f: TurnFacts): Drafts => {
  const { plan, tally, crash } = f;
  if (plan.kind === 'self' || plan.kind === 'flat') return none;
  const wake = f.provenance.includes('wake');
  const base = turnOutcome.of(tally, [], wake, crash);
  const extra = {
    ...(base.replySeq === undefined ? {} : { replySeq: base.replySeq }),
    ...(plan.operator ? { operator: f.message } : {}),
  };
  // An interrupted turn's `stopped` is only a digest note, so no manager restarts what the
  // operator just stopped (§ 5).
  if (tally.interrupted) {
    const to = [...plan.targets, ...(plan.note === null ? [] : [plan.note])];
    const notes = to.map((m) => noteOf(m, false, 'stopped by the operator', base.text, extra));
    return { copies: [], notes };
  }
  // A turn a nudge sequence's step limit killed (§ 20) is a `stopped` naming that cause, waking
  // like any `stopped`: the daemon cut the work short, and only the manager can take it up again.
  if (tally.limited) {
    const text = entryText.prefixed("ended by the daemon's compaction time limit", base.text);
    const copies = plan.targets.map((manager): Draft => ({
      manager,
      kind: 'stopped',
      waking: true,
      text,
      ...extra,
      ...others(plan.targets, manager),
    }));
    return { copies, notes: sideNote(plan, 'stopped', text, extra) };
  }
  // An `operator`-only turn's note (§ 5, § 22 R1) wakes for a `blocked` or a crash. Its waking
  // `done` after the manager's own turn asked needs that turn's record (the next slice).
  if (plan.kind === 'operator') {
    const [ancestor = ''] = plan.targets;
    const waking = base.kind === 'blocked' || base.kind === 'crashed';
    const words = `${base.kind}, on the operator's turn`;
    return { copies: [], notes: [noteOf(ancestor, waking, words, base.text, extra)] };
  }
  const copies = plan.targets.map((manager): Draft => {
    const sends = plan.kind === 'senders' ? [f.modeOf(manager)] : [];
    const { kind, waking, text } = turnOutcome.of(tally, sends, wake, crash);
    return { manager, kind, waking, text, ...extra, ...others(plan.targets, manager) };
  });
  return { copies, notes: sideNote(plan, base.kind, base.text, extra) };
};

// An ask is routed when raised, always waking (§§ 5, 6), an `operator`-only turn's too (R1).
const ask = (plan: RoutePlan, payload: EventPayloads['ask'], message: string): Drafts => {
  if (plan.kind === 'self' || plan.kind === 'flat') return none;
  const options = payload.options === undefined ? '' : ` [${payload.options.join(' / ')}]`;
  const text = entryText.clip(`${payload.question}${options}`);
  const extra = { askId: payload.askId, ...(plan.operator ? { operator: message } : {}) };
  const copies = plan.targets.map((manager): Draft => ({
    manager,
    kind: 'ask',
    waking: true,
    text,
    ...extra,
    ...others(plan.targets, manager),
  }));
  return { copies, notes: sideNote(plan, 'ask', text, plan.operator ? { operator: message } : {}) };
};

export const routeDrafts: { turn: typeof turn; ask: typeof ask } = { turn, ask };
