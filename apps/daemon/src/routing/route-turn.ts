import type { FluxEvent } from '@flux/protocol';

import type { Draft, Drafts, TurnFacts } from './route-drafts.ts';
import { routeDrafts } from './route-drafts.ts';
import { routeMarks } from './route-marks.ts';
import { routePlan } from './route-plan.ts';
import type { PartsOptions } from './turn-sources.ts';
import { turnSources } from './turn-sources.ts';
import type { TurnEnd, TurnTally } from './turn-tally.ts';

// A routed turn's end, written to the inboxes (ADR 0042 § 5), each entry with its `routed` event
// in one transaction, emitted after it commits. An older build's `ask` is not routed.

const { operatorMessage, sourcesOf } = turnSources;

type Writing = Pick<PartsOptions, 'inbox' | 'log' | 'emit' | 'newId'>;

// Each entry commits with its `routed` event and is emitted at once, so a later throw leaves
// nothing committed unbroadcast.
const write = (o: Writing, child: string, drafts: Drafts): void => {
  const add = (draft: Draft, id: string): void => {
    let routed: FluxEvent | null = null;
    o.inbox.add({ ...draft, id, child }, (s) => {
      const payload = {
        target: s.manager,
        entryId: s.id,
        kind: s.kind,
        waking: s.waking,
      };
      routed = o.log.append(child, { type: 'routed', payload });
    });
    if (routed !== null) o.emit(routed);
  };
  const shared = o.newId();
  for (const copy of drafts.copies) add(copy, shared);
  for (const note of drafts.notes) add(note, o.newId());
};

const turnFacts = (o: PartsOptions, session: string, t: TurnTally, end: TurnEnd): TurnFacts => {
  const provenance = sourcesOf(o, session, t);
  const plan = routePlan.plan(o.tree(), session, provenance, o.covers);
  return {
    plan,
    tally: t,
    provenance,
    crash: end === 'crashed',
    message: operatorMessage(o, session, t),
    armed: plan.kind === 'operator' && o.marks.has(plan.targets[0] ?? '', 'armed'),
  };
};

// A turn that was neither `operator`-only nor `self` (§§ 5, 6).
const ownTurn = (provenance: readonly string[]): boolean => {
  const sources = provenance.filter((s) => s !== 'self');
  return sources.length === 0 ? provenance.length === 0 : !sources.every((s) => s === 'operator');
};

// A turn's outcome and the mark it leaves (route-marks.ts).
const turnEnd = (o: PartsOptions, session: string, t: TurnTally, end: TurnEnd): void => {
  const facts = turnFacts(o, session, t, end);
  const drafts = routeDrafts.turn(facts);
  write(o, session, drafts);
  // § 6's progress flush, marked once the session is at rest (progress-flush.ts).
  o.progress.ended(session, facts.plan.kind === 'self' ? null : ownTurn(facts.provenance));
  routeMarks.kept(o.marks, o.tree(), session, { ...facts, drafts });
};

// The open turn's outcome as its end would route it now, writing nothing: the phone rule reads it
// at the field marshal's `turn.ended`, which the notifier judges before the router sees it (§ 13).
const outcome = (o: PartsOptions, session: string, t: TurnTally) =>
  routeDrafts.turn(turnFacts(o, session, t, 'idle')).outcome;

export const routeTurn: {
  turn: typeof turnEnd;
  write: typeof write;
  outcome: typeof outcome;
} = { turn: turnEnd, write, outcome };
