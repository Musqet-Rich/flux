import { entryText } from './entry-text.ts';
import type { NewEntry } from './inbox-entry.ts';
import type { RoutePlan } from './route-plan.ts';
import type { TurnOutcome } from './turn-outcome.ts';
import { turnOutcome } from './turn-outcome.ts';
import type { TurnTally } from './turn-tally.ts';

// The entries an outcome becomes (ADR 0042 § 5, as ADR 0063 § 5 amends it), pure: `copies` share
// one id and name each other (`also`), `notes` get their own. The router (route-parts.ts) assigns
// the ids and writes them.

export type Draft = Omit<NewEntry, 'id' | 'child'>;

export interface Drafts {
  copies: Draft[];
  notes: Draft[];
  // The turn's outcome, when it has one (route-marks.ts keeps the arm from it), and whether an
  // `operator`-only turn's note spent its ancestor's arm.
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
  // The `operator` plan's ancestor is armed: its next `done` note wakes it, once (§ 5).
  armed: boolean;
}

type Extra = Pick<Draft, 'replySeq' | 'operator'>;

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

// A turn a nudge sequence's step limit killed (§ 20): the daemon cut the work short, so a turn
// with no report, or only plain progress, is a waking `stopped`; one that reported more keeps its
// report. Both name the cause.
const limitedOf = (o: TurnOutcome): TurnOutcome => {
  const quiet = o.kind === 'stopped' || o.kind === 'info';
  const text = entryText.prefixed(limitWords, o.text);
  return quiet ? { ...o, kind: 'stopped', waking: true, text } : { ...o, text };
};

// An `operator`-only turn's note (§ 5, § 22 R1). A typed report wakes by its kind and needs alone
// (ADR 0063 § 5.1) and spends the ancestor's arm only when it wakes. A turn with no report wakes
// for a crash; otherwise its reply is its status (ADR 0049), so one with a reply spends the arm as
// a `done` would, and wakes then; a slash command or an empty end has no reply to stand. A digest
// note is progress: it ages out within 60 minutes like any digest report, or flushes sooner with
// a quiet subtree (§ 5.1, digest-flush.ts).
const operatorNote = (f: TurnFacts, base: TurnOutcome, extra: Extra): Drafts => {
  const [ancestor = ''] = f.plan.targets;
  const replied = (f.tally.reply?.text.trim() ?? '') !== '';
  const spent = f.armed && (base.reported ? base.waking : base.kind === 'stopped' && replied);
  const waking = base.reported ? base.waking : spent || base.kind === 'crashed';
  const limit = f.tally.limited ? `, ${limitWords}` : '';
  const words = `${base.kind}, on the operator's turn${limit}`;
  const note = noteOf(ancestor, waking, words, base.text, extra);
  const notes = [waking ? note : { ...note, digest: 'progress' as const }];
  return { copies: [], notes, outcome: base, spent };
};

// § 6's flush for a digest copy (digest-flush.ts): a `wake` turn's `done` or passing `info` is a
// general's progress, which also flushes with a quiet subtree. Any digest ages out (60 minutes).
const flushed = (f: TurnFacts, d: Draft): Draft => {
  if (d.waking) return d;
  const progress = f.provenance.includes('wake') && (d.kind === 'done' || d.kind === 'info');
  return progress ? { ...d, digest: 'progress' } : d;
};

// One target's copy of the outcome.
const copyOf = (f: TurnFacts, base: TurnOutcome, manager: string, extra: Extra): Draft => {
  const { kind, waking, text } = f.tally.limited ? limitedOf(base) : base;
  return flushed(f, { manager, kind, waking, text, ...extra, ...others(f.plan.targets, manager) });
};

const turn = (f: TurnFacts): Drafts => {
  const { plan, tally } = f;
  if (plan.kind === 'self') return none;
  const raw = turnOutcome.of(tally, f.crash);
  // Nothing routed, but the phone rule still reads the field marshal's outcome (§ 13).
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
  const copies = plan.targets.map((manager) => copyOf(f, raw, manager, extra));
  const words = tally.limited ? `${limitedOf(raw).kind}, ${limitWords}` : raw.kind;
  return { copies, notes: sideNote(plan, words, raw.text, extra), outcome: raw };
};

export const routeDrafts: { turn: typeof turn } = { turn };
