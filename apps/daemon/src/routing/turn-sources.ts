import type { FluxEvent } from '@flux/protocol';

import type { ReportMode, ReportStore } from '../chain-floor/create-report-store.ts';
import type { EventLog } from '../create-event-log.ts';
import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import type { RoutingMarks } from './create-routing-marks.ts';
import { entryText } from './entry-text.ts';
import type { QuietParts } from './idle-lane.ts';
import type { LateCompletion } from './late-completion.ts';
import type { TallyWrite, TurnTally } from './turn-tally.ts';
import { turnTally } from './turn-tally.ts';

// What the router's parts share (route-parts.ts, route-turn.ts), and what a turn's writes say:
// who sent them, in which `report` mode, and the operator's message (ADR 0042 §§ 4, 5).

export interface PartsOptions extends QuietParts {
  log: EventLog;
  inbox: InboxStore;
  // § 6's late completion (late-completion.ts).
  late: LateCompletion;
  // § 11's due storm flush, from delivery (open-routing.ts); none in a router on its own.
  stormDue?: (manager: string) => boolean;
  // The clock § 6's digest flush ages `batch` entries by (digest-flush.ts).
  now: () => number;
  reports: ReportStore;
  marks: RoutingMarks;
  emit: (event: FluxEvent) => void;
  newId: () => string;
  tree: () => TreeIndex;
  covers: (manager: string, session: string) => boolean;
  // The session is subscribed to a PR (a `pr_watch` row, ADR 0063 § 7): ending its turn idle is
  // how it waits, so its idle alone wakes no one. Its turns are judged as any other's.
  subscribed: (session: string) => boolean;
}

// A write's sender: its `report_sends` row's manager, or the operator; null for neither (a nudge
// sequence's own row).
const senderOf = (o: Pick<PartsOptions, 'reports'>, session: string, w: TallyWrite) => {
  const send = o.reports.sendOf(session, w.seq);
  if (send !== undefined) return `manager:${send.manager}`;
  return w.operator ? 'operator' : null;
};

// Whether the session's harness folds a write sent mid-turn into the running turn (Claude, pi),
// as turn-provenance.ts's `folds`; opencode runs it as a turn of its own.
const foldsOf = (o: PartsOptions, session: string): boolean =>
  o.tree().get(session)?.harness !== 'opencode';

// The writes the turn took (turn-tally.ts).
const writesOf = (o: PartsOptions, session: string, t: TurnTally): TallyWrite[] =>
  turnTally.taken(t, foldsOf(o, session));

// § 5's operator message, clipped to 100 characters: the newest write the operator sent, never a
// nudge sequence's own row (its nudge, `/compact` or resume text).
const operatorMessage = (o: PartsOptions, session: string, t: TurnTally): string => {
  if (t.interrupted) return 'interrupted by the operator';
  const own = writesOf(o, session, t).findLast((w) => w.operator);
  return own === undefined ? 'operator involved' : entryText.short(own.text, 100);
};

// A sender's mode over its writes in the turn: `batch` only when every row it recorded says so,
// so a missing `report_sends` row counts as `each` (slice gap G6).
const modeOf = (o: PartsOptions, session: string, t: TurnTally, manager: string): ReportMode => {
  const mine = writesOf(o, session, t).flatMap((w) => {
    const send = o.reports.sendOf(session, w.seq);
    return send?.manager === manager ? [send.report] : [];
  });
  return mine.length > 0 && mine.every((r) => r === 'batch') ? 'batch' : 'each';
};

// The turn's sources: its `turn.started` provenance, which a write folded in after it never
// reaches, plus the sender of each write that counts for it. § 4 adds `operator` to an
// interrupted turn, whose logged provenance may be empty (slice gap G1).
const sourcesOf = (o: PartsOptions, session: string, t: TurnTally): string[] => {
  const writes = writesOf(o, session, t).flatMap((w) => senderOf(o, session, w) ?? []);
  const interrupt = t.interrupted ? ['operator'] : [];
  return [...new Set([...t.provenance, ...writes, ...interrupt])];
};

// Whether any of `writes` is new work: sent by the operator or a manager, not a nudge sequence's
// own row (§ 22's "no unconsumed write").
const anySent = (o: Pick<PartsOptions, 'reports'>, session: string, writes: TallyWrite[]) =>
  writes.some((w) => senderOf(o, session, w) !== null);

export const turnSources: {
  anySent: typeof anySent;
  foldsOf: typeof foldsOf;
  writesOf: typeof writesOf;
  operatorMessage: typeof operatorMessage;
  modeOf: typeof modeOf;
  sourcesOf: typeof sourcesOf;
} = { anySent, foldsOf, writesOf, operatorMessage, modeOf, sourcesOf };
