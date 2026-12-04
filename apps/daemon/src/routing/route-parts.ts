import type { FluxEvent, KnownEvent } from '@flux/protocol';

import type { ReportMode, ReportStore } from '../chain-floor/create-report-store.ts';
import type { EventLog } from '../create-event-log.ts';
import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import { entryText } from './entry-text.ts';
import type { Draft, Drafts, TurnFacts } from './route-drafts.ts';
import { routeDrafts } from './route-drafts.ts';
import { routePlan } from './route-plan.ts';
import type { TurnEnd, TurnTally } from './turn-tally.ts';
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
}

// § 5's operator message, clipped to 100 characters: the newest write no `chain` manager's send
// recorded (a plain manager's send reads the same, which only colours the flag's text).
const operatorMessage = (o: PartsOptions, session: string, t: TurnTally): string => {
  if (t.interrupted) return 'interrupted by the operator';
  const own = t.writes.findLast((w) => o.reports.sendOf(session, w.seq) === undefined);
  return own === undefined ? 'operator involved' : entryText.short(own.text, 100);
};

// A sender's mode over its writes in the turn: `batch` only when every row it recorded says so,
// so a missing `report_sends` row counts as `each` (slice gap G6).
const modeOf = (o: PartsOptions, session: string, t: TurnTally, manager: string): ReportMode => {
  const mine = t.writes.flatMap((w) => {
    const send = o.reports.sendOf(session, w.seq);
    return send?.manager === manager ? [send.report] : [];
  });
  return mine.length > 0 && mine.every((r) => r === 'batch') ? 'batch' : 'each';
};

const write = (o: PartsOptions, child: string, drafts: Drafts): void => {
  const events: FluxEvent[] = [];
  const add = (draft: Draft, id: string): void => {
    o.inbox.add({ ...draft, id, child }, (s) => {
      const payload = { target: s.manager, entryId: s.id, kind: s.kind, waking: s.waking };
      events.push(o.log.append(child, { type: 'routed', payload }));
    });
  };
  const shared = o.newId();
  for (const copy of drafts.copies) add(copy, shared);
  for (const note of drafts.notes) add(note, o.newId());
  for (const event of events) o.emit(event);
};

// § 4 adds `operator` to an interrupted turn; a held write's interrupted turn may have logged an
// empty provenance (slice gap G1), so the router adds it here.
const provenanceOf = (t: TurnTally): string[] =>
  t.interrupted && !t.provenance.includes('operator')
    ? [...t.provenance, 'operator']
    : t.provenance;

const turnFacts = (o: PartsOptions, session: string, t: TurnTally, end: TurnEnd): TurnFacts => {
  const provenance = provenanceOf(t);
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
  end !== null && end !== 'closed' && o.tree().get(session)?.chain !== true;

export const routeParts = (o: PartsOptions): Parts => {
  const tallies = new Map<string, TurnTally>();
  const tallyOf = (session: string): TurnTally => {
    const found = tallies.get(session) ?? turnTally.fresh();
    tallies.set(session, found);
    return found;
  };
  return {
    observe: (event) => {
      const { session } = event;
      const t = tallyOf(session);
      const end = turnTally.observe(t, event);
      if (event.type === 'ask' && event.parent === undefined) {
        const plan = routePlan.plan(o.tree(), session, t.provenance, o.covers);
        write(o, session, routeDrafts.ask(plan, event.payload, operatorMessage(o, session, t)));
      }
      if (routesTurn(o, session, end))
        write(o, session, routeDrafts.turn(turnFacts(o, session, t, end)));
      if (end !== null) turnTally.reset(t);
    },
    interrupted: (session) => {
      const t = tallyOf(session);
      if (t.running) t.interrupted = true;
    },
  };
};
