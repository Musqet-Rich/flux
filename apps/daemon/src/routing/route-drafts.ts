import type { EventPayloads } from '@flux/protocol';

import type { ReportMode } from './classify-turn.ts';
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
  // The turn's outcome before any target's `report` mode, when it has one (route-parts.ts keeps
  // § 19's marks from it), and whether an `operator`-only turn's note spent its ancestor's arm.
  outcome?: TurnOutcome;
  spent?: boolean;
}

export interface TurnFacts {
  plan: RoutePlan;
  tally: TurnTally;
  provenance: readonly string[];
  crash: boolean;
  modeOf: (manager: string) => ReportMode;
  // The operator's message, clipped, for § 5's `operator involved`.
  message: string;
  judge: Judge;
  // The session is a `chain` manager: its own turn's rules (manager-outcome.ts).
  manager: ManagerFacts | null;
  // The `operator` plan's ancestor is armed: its next `done` note wakes it, once (§ 5).
  armed: boolean;
  // § 22's idle lane (idle-lane.ts): a routed captain's turn that left it quiet, waking from an
  // `each` send (`idleWoke` when only the flag made it so, for when new work takes it back).
  idle: boolean;
  // A turn with no sender that follows one whose `idle` waits, from `batch` sends only (the turn a
  // task's end starts): judged as from a `batch` send (R4: a batch child's idle is digest).
  batchIdle: boolean;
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

// The outcome for one target's `report` modes, after a manager's own rules; null for none.
const outcomeOf = (f: TurnFacts, sends: readonly ReportMode[]): TurnOutcome | null => {
  const wake = f.provenance.includes('wake');
  const o = turnOutcome.of(f.tally, sends, wake, f.crash, f.judge);
  return f.manager === null ? o : managerOutcome.of(o, f.tally, f.manager, wake);
};

// A turn a nudge sequence's step limit killed (§ 20): the daemon cut the work short, so a turn
// that reported no `done` or `blocked` is a waking `stopped`; one that did keeps its report. Both
// name the cause.
const limitedOf = (o: TurnOutcome): TurnOutcome => {
  const quiet = o.kind === 'stopped' || o.kind === 'info';
  const text = entryText.prefixed(limitWords, o.text);
  return quiet ? { ...o, kind: 'stopped', waking: true, text } : { ...o, text };
};

// An `operator`-only turn's note (§ 5, § 22 R1) wakes for a `blocked` (a `needs:` counts) or a
// crash, and for a `done` when its ancestor is armed, spending the arm. A § 19 repeat is digest.
// The turn's reply is its status (ADR 0049), so one that ends asking nothing with a reply, and no
// `done`, spends the arm as a `done` would; a slash command or an empty end has no reply to stand.
const replied = (f: TurnFacts, base: TurnOutcome): boolean =>
  base.kind === 'done' ||
  (['stopped', 'info'].includes(base.kind) && (f.tally.reply?.text.trim() ?? '') !== '');

const operatorNote = (f: TurnFacts, base: TurnOutcome, extra: Extra): Drafts => {
  const [ancestor = ''] = f.plan.targets;
  const spent = f.armed && replied(f, base);
  const asks = ['blocked', 'needs'].includes(base.kind) && base.asked !== 'repeat';
  const waking = spent || asks || base.kind === 'crashed';
  const limit = f.tally.limited ? `, ${limitWords}` : '';
  const words = `${base.kind}, on the operator's turn${limit}`;
  const notes = [noteOf(ancestor, waking, words, base.text, extra)];
  return { copies: [], notes, outcome: base, spent };
};

// The `report` modes a target's outcome is judged by (`batchIdle`, above).
const sendsOf = (f: TurnFacts, manager: string): ReportMode[] => {
  if (f.plan.kind === 'senders') return [f.modeOf(manager)];
  return f.batchIdle ? ['batch'] : [];
};

// § 6's flush for a digest copy (digest-flush.ts): a `batch` send's goes with its batch, a `wake`
// turn's `done` or passing `info` is a general's progress. Anything else only rides along.
const flushed = (f: TurnFacts, d: Draft): Draft => {
  if (d.waking) return d;
  if (sendsOf(f, d.manager).includes('batch')) return { ...d, digest: 'batch' };
  const progress = f.provenance.includes('wake') && (d.kind === 'done' || d.kind === 'info');
  return progress ? { ...d, digest: 'progress' } : d;
};

const turn = (f: TurnFacts): Drafts => {
  const { plan, tally } = f;
  if (plan.kind === 'self') return none;
  const raw = turnOutcome.of(tally, [], f.provenance.includes('wake'), f.crash, f.judge);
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
  const base = outcomeOf(f, []);
  const copies = plan.targets.flatMap((manager): Draft[] => {
    const found = outcomeOf(f, sendsOf(f, manager));
    if (found === null) return [];
    const { kind, waking, text } = tally.limited ? limitedOf(found) : found;
    const draft = { manager, kind, waking, text, ...extra, ...others(plan.targets, manager) };
    if (!f.idle) return [flushed(f, draft)];
    // R4: waking from an `each` send, a § 19 repeat's too, since the repeat holds back the question,
    // not the idle news. An ancestor's outcome counts as `each`, but for a `wake` turn's progress.
    // A session subscribed to a PR is idle by choice, the PR's change waking it (ADR 0063 § 7).
    const each =
      f.judge.subscribed !== true &&
      (plan.kind === 'senders'
        ? f.modeOf(manager) === 'each'
        : !f.batchIdle && !f.provenance.includes('wake'));
    const woke = each && !waking ? { idleWoke: true } : {};
    return [flushed(f, { ...draft, idle: true, waking: waking || each, ...woke })];
  });
  if (base === null) return { copies, notes: [], outcome: raw };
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
