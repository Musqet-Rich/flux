import type { FluxEvent } from '@flux/protocol';

import type { ReportStore } from '../chain-floor/create-report-store.ts';
import type { EventLog } from '../create-event-log.ts';
import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import type { RoutingMarks } from './create-routing-marks.ts';
import { entryText } from './entry-text.ts';
import type { ProgressFlush } from './progress-flush.ts';
import type { QuietProbe } from './subtree-quiet.ts';
import type { TallyWrite, TurnTally } from './turn-tally.ts';
import { turnTally } from './turn-tally.ts';

// What the router's parts share (route-parts.ts, route-turn.ts), and what a turn's writes say:
// who sent them, and the operator's message (ADR 0042 §§ 4, 5).

export interface PartsOptions {
  log: EventLog;
  inbox: InboxStore;
  // What § 4's quiet test reads beyond a session's state: its hold and its open tasks.
  quiet: QuietProbe;
  // § 6's progress flush (progress-flush.ts).
  progress: ProgressFlush;
  // § 11's due storm flush, from delivery (open-routing.ts); none in a router on its own.
  stormDue?: (manager: string) => boolean;
  // The clock § 6's digest flush ages digest entries by (digest-flush.ts).
  now: () => number;
  reports: ReportStore;
  marks: RoutingMarks;
  emit: (event: FluxEvent) => void;
  newId: () => string;
  tree: () => TreeIndex;
  covers: (manager: string, session: string) => boolean;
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

// The turn's sources: its `turn.started` provenance, which a write folded in after it never
// reaches, plus the sender of each write that counts for it. § 4 adds `operator` to an
// interrupted turn, whose logged provenance may be empty (slice gap G1).
const sourcesOf = (o: PartsOptions, session: string, t: TurnTally): string[] => {
  const writes = writesOf(o, session, t).flatMap((w) => senderOf(o, session, w) ?? []);
  const interrupt = t.interrupted ? ['operator'] : [];
  return [...new Set([...t.provenance, ...writes, ...interrupt])];
};

export const turnSources: {
  foldsOf: typeof foldsOf;
  writesOf: typeof writesOf;
  operatorMessage: typeof operatorMessage;
  sourcesOf: typeof sourcesOf;
} = { foldsOf, writesOf, operatorMessage, sourcesOf };
