import type { EventPayloads, FluxEvent, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { ReportMode, ReportStore } from '../chain-floor/create-report-store.ts';
import type { EventLog } from '../create-event-log.ts';
import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import { entryText } from './entry-text.ts';
import type { Draft, Drafts, TurnFacts } from './route-drafts.ts';
import { routeDrafts } from './route-drafts.ts';
import { routePlan } from './route-plan.ts';
import type { RowOf, TallyWrite, TurnEnd, TurnTally } from './turn-tally.ts';
import { turnTally } from './turn-tally.ts';

// The router's moving parts (create-router.ts): a tally per session, and the writes, each entry
// with its `routed` event in one transaction, emitted after it commits.

export interface PartsOptions {
  log: EventLog;
  inbox: InboxStore;
  reports: ReportStore;
  emit: (event: FluxEvent) => void;
  newId: () => string;
  tree: () => TreeIndex;
  covers: (manager: string, session: string) => boolean;
}

export interface Parts {
  observe: (event: KnownEvent) => void;
  interrupted: (session: string) => void;
  limited: (session: string) => void;
  operatorWrote: (session: string, seq: number) => void;
  closed: (session: string) => void;
}

// A write's sender: its `report_sends` row's manager, or the operator; null for neither (a nudge
// sequence's own row).
const senderOf = (o: PartsOptions, session: string, w: TallyWrite): string | null => {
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

// A top-level `msg.user` row read back from the log by its seq.
const rowOf =
  (o: PartsOptions, session: string): RowOf =>
  (seq) => {
    const [event] = o.log.read(session, seq - 1, 1).events;
    if (event === undefined || event.seq !== seq || !fluxEvent.isKnown(event)) return null;
    if (event.type !== 'msg.user' || event.parent !== undefined) return null;
    return { text: event.payload.text, deferred: event.payload.deferred === true };
  };

// Each entry commits with its `routed` event and is emitted at once, so a later throw leaves
// nothing committed unbroadcast.
const write = (o: PartsOptions, child: string, drafts: Drafts): void => {
  const add = (draft: Draft, id: string): void => {
    let routed: FluxEvent | null = null;
    o.inbox.add({ ...draft, id, child }, (s) => {
      const payload = { target: s.manager, entryId: s.id, kind: s.kind, waking: s.waking };
      routed = o.log.append(child, { type: 'routed', payload });
    });
    if (routed !== null) o.emit(routed);
  };
  const shared = o.newId();
  for (const copy of drafts.copies) add(copy, shared);
  for (const note of drafts.notes) add(note, o.newId());
};

// The turn's sources: its `turn.started` provenance, which a write folded in after it never
// reaches, plus the sender of each write that counts for it. § 4 adds `operator` to an
// interrupted turn, whose logged provenance may be empty (slice gap G1).
const sourcesOf = (o: PartsOptions, session: string, t: TurnTally): string[] => {
  const writes = writesOf(o, session, t).flatMap((w) => senderOf(o, session, w) ?? []);
  const interrupt = t.interrupted ? ['operator'] : [];
  return [...new Set([...t.provenance, ...writes, ...interrupt])];
};

const turnFacts = (o: PartsOptions, session: string, t: TurnTally, end: TurnEnd): TurnFacts => {
  const provenance = sourcesOf(o, session, t);
  return {
    plan: routePlan.plan(o.tree(), session, provenance, o.covers),
    tally: t,
    provenance,
    crash: end === 'crashed',
    modeOf: (manager) => modeOf(o, session, t, manager),
    message: operatorMessage(o, session, t),
  };
};

// A `chain` manager's own turn (its `stopped` only with a quiet subtree, structural completion,
// the record that arms an operator note's waking `done`) is routed from the next slice.
const routesTurn = (o: PartsOptions, session: string, end: TurnEnd): boolean =>
  (end === 'idle' || end === 'crashed') && o.tree().get(session)?.chain !== true;

// An ask is routed as it is raised, by the running turn's sources.
const ask = (o: PartsOptions, session: string, t: TurnTally, payload: EventPayloads['ask']) => {
  const plan = routePlan.plan(o.tree(), session, sourcesOf(o, session, t), o.covers);
  write(o, session, routeDrafts.ask(plan, payload, operatorMessage(o, session, t)));
};

export const routeParts = (o: PartsOptions): Parts => {
  const tallies = new Map<string, TurnTally>();
  const tallyOf = (session: string): TurnTally => {
    const found = tallies.get(session) ?? turnTally.fresh();
    tallies.set(session, found);
    return found;
  };
  const route = (session: string, t: TurnTally, end: TurnEnd): void => {
    if (routesTurn(o, session, end)) {
      write(o, session, routeDrafts.turn(turnFacts(o, session, t, end)));
    }
    if (end !== null) turnTally.reset(t, foldsOf(o, session));
  };
  return {
    observe: (event) => {
      const { session } = event;
      const t = tallyOf(session);
      if (turnTally.dangling(t, event))
        route(session, t, turnTally.danglingEnd(t, rowOf(o, session)));
      const end = turnTally.observe(t, event);
      if (event.type === 'ask' && event.parent === undefined) ask(o, session, t, event.payload);
      route(session, t, end);
      // The process is gone: nothing it was sent will be taken (turn-provenance.ts `discard`),
      // except a nudge sequence's held writes, which it delivers to the next process.
      if (event.type === 'session.state' && event.payload.state === 'ended') {
        t.writes = t.writes.filter((w) => w.deferred);
      }
      if (turnTally.empty(t)) tallies.delete(session);
    },
    // Nothing sent is taken after an interrupt (turn-provenance.ts `interrupted`).
    interrupted: (session) => {
      const t = tallies.get(session);
      if (t === undefined) return;
      t.writes = [];
      if (t.open) t.interrupted = true;
    },
    // A nudge sequence's step limit killed the running turn: it ends as it stands.
    limited: (session) => {
      const t = tallies.get(session);
      if (t?.open === true) t.limited = true;
    },
    closed: (session) => {
      tallies.delete(session);
    },
    operatorWrote: (session, seq) => {
      const found = tallies.get(session)?.writes.find((w) => w.seq === seq);
      if (found !== undefined) found.operator = true;
    },
  };
};
