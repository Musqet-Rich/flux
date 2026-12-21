import type { EventPayloads } from '@flux/protocol';

import { entryText } from './entry-text.ts';
import type { NewEntry } from './inbox-entry.ts';
import type { ManagerFacts } from './manager-outcome.ts';
import { managerOutcome } from './manager-outcome.ts';
import type { RoutePlan } from './route-plan.ts';
import type { Judge, TurnOutcome } from './turn-outcome.ts';
import { turnOutcome } from './turn-outcome.ts';
import type { TurnTally } from './turn-tally.ts';

// The entries an outcome becomes (ADR 0042 § 5), pure: `copies` share one id and name each other
// (`also`), `notes` get their own. The router (route-parts.ts) assigns the ids and writes them.

export type Draft = Omit<NewEntry, 'id' | 'child'>;

export interface Drafts {
  copies: Draft[];
  notes: Draft[];
  // The turn's outcome, when it has one (route-parts.ts keeps § 19's marks from it), and whether an `operator`-only turn's note spent its ancestor's arm.
  outcome?: TurnOutcome;
  spent?: boolean;
}

export interface TurnFacts {
  plan: RoutePlan;
  tally: TurnTally;
  provenance: readonly string[];
  crash: boolean;
  // The operator's message, clipped, for § 5's `operator involved`.
  message: string;
  judge: Judge;
  // The session is a `chain` manager: its own turn's rules (manager-outcome.ts).
  manager: ManagerFacts | null;
  // The `operator` plan's ancestor is armed: its next `done` note wakes it, once (§ 5).
  armed: boolean;
  // § 22's idle lane (idle-lane.ts): a routed captain's turn that left it quiet, waking (`idleWoke`
  // when only the flag made it so, for when new work takes it back).
  idle: boolean;
}

type Extra = Pick<Draft, 'replySeq' | 'operator' | 'askId'>;

const none: Drafts = { copies: [], notes: [] };

const limitWords = "ended by the daemon's compaction time limit";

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
const sideNote = (plan: RoutePlan, words: string, line: string, extra: Extra): Draft[] =>
  plan.note === null
    ? []
    : [noteOf(plan.note, false, `${words}, sent to ${plan.targets.join(', ')}`, line, extra)];

// The outcome after a manager's own rules; null for none.
const outcomeOf = (f: TurnFacts, raw: TurnOutcome): TurnOutcome | null =>
  f.manager === null
    ? raw
    : managerOutcome.of(raw, f.tally, f.manager, f.provenance.includes('wake'));

// A turn a nudge sequence's step limit killed (§ 20): the daemon cut the work short, so a turn
// that reported no `done` or `blocked` is a waking `stopped`; one that did keeps its report. Both
// name the cause.
const limitedOf = (o: TurnOutcome): TurnOutcome => {
  const quiet = o.kind === 'stopped' || o.kind === 'info';
  const text = entryText.prefixed(limitWords, o.text);
  return quiet ? { ...o, kind: 'stopped', waking: true, text } : { ...o, text };
};

// An `operator`-only turn's note (§ 5, § 22 R1), on the notify path, wakes for a `blocked` (a `needs:` counts) or a
// crash, and for a `done` when its ancestor is armed, spending the arm. A § 19 repeat is digest.
// The turn's reply is its status (ADR 0049), so one that ends asking nothing with a reply, and no
// `done`, spends the arm as a `done` would; a slash command or an empty end has no reply to stand.
const replied = (f: TurnFacts, base: TurnOutcome): boolean =>
  base.kind === 'done' ||
  (['stopped', 'info'].includes(base.kind) && (f.tally.reply?.text.trim() ?? '') !== '');

const operatorNote = (f: TurnFacts, base: TurnOutcome, extra: Extra): Drafts => {
  const [ancestor = ''] = f.plan.targets;
  const asks = ['blocked', 'needs'].includes(base.kind) && base.asked !== 'repeat';
  // A typed report wakes by its kind and needs alone on every turn (ADR 0063 § 5.1), and spends
  // the arm only when it wakes; R1's arm deciding the wake is the notify path's.
  const typed = base.typed === true;
  const spent = f.armed && (typed ? base.waking : replied(f, base));
  const waking = typed ? base.waking : spent || asks || base.kind === 'crashed';
  const limit = f.tally.limited ? `, ${limitWords}` : '';
  const words = `${base.kind}, on the operator's turn${limit}`;
  const notes = [noteOf(ancestor, waking, words, base.text, extra)];
  return { copies: [], notes, outcome: base, spent };
};

// § 6's flush for a digest copy (digest-flush.ts): a `wake` turn's `done` or passing `info` is a
// general's progress, which also flushes with a quiet subtree. Any digest ages out (60 minutes).
const flushed = (f: TurnFacts, d: Draft): Draft => {
  if (d.waking) return d;
  const progress = f.provenance.includes('wake') && (d.kind === 'done' || d.kind === 'info');
  return progress ? { ...d, digest: 'progress' } : d;
};

// One target's copy of the outcome, with § 22's idle flag when the turn left the captain quiet.
const copyOf = (f: TurnFacts, base: TurnOutcome, manager: string, extra: Extra): Draft => {
  const { kind, waking, text } = f.tally.limited ? limitedOf(base) : base;
  const draft = {
    manager,
    kind,
    waking,
    text,
    ...extra,
    ...others(f.plan.targets, manager),
  };
  if (!f.idle) return flushed(f, draft);
  // R4: waking, a § 19 repeat's too, since the repeat holds back the question, not the idle news,
  // but for a `wake` turn's progress to an ancestor. A session subscribed to a PR is idle by
  // choice, the PR's change waking it (ADR 0063 § 7): its idle wakes no one.
  const each =
    f.judge.subscribed !== true && (f.plan.kind === 'senders' || !f.provenance.includes('wake'));
  const woke = each && !waking ? { idleWoke: true } : {};
  return flushed(f, { ...draft, idle: true, waking: waking || each, ...woke });
};

const turn = (f: TurnFacts): Drafts => {
  const { plan, tally } = f;
  if (plan.kind === 'self') return none;
  const raw = turnOutcome.of(tally, f.provenance.includes('wake'), f.crash, f.judge);
  // Nothing routed, but the field marshal's own question still goes pending (§ 19).
  if (plan.kind === 'flat') return { ...none, outcome: raw };
  // § 22 R2: the reply goes back to the manager that sent the turn (or woke it), never a child's
  // reply to the operator.
  const reply =
    raw.replySeq === undefined || plan.kind === 'operator' ? {} : { replySeq: raw.replySeq };
  const extra = {
    ...reply,
    ...(plan.operator ? { operator: f.message } : {}),
  };
  // An interrupted turn's `stopped` is only a digest note, so no manager restarts what the
  // operator just stopped (§ 5).
  if (tally.interrupted) {
    const to = [...plan.targets, ...(plan.note === null ? [] : [plan.note])];
    const notes = to.map((m) => noteOf(m, false, 'stopped by the operator', raw.text, extra));
    return { copies: [], notes };
  }
  // Checked before the limit, so an `operator`-only turn's entry stays a note (§ 22 R1).
  if (plan.kind === 'operator') return operatorNote(f, raw, extra);
  const base = outcomeOf(f, raw);
  if (base === null) return { copies: [], notes: [], outcome: raw };
  const copies = plan.targets.map((manager) => copyOf(f, base, manager, extra));
  const words = tally.limited ? `${limitedOf(base).kind}, ${limitWords}` : base.kind;
  return { copies, notes: sideNote(plan, words, base.text, extra), outcome: raw };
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
