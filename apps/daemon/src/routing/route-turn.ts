import type { EventPayloads, FluxEvent } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { Draft, Drafts, TurnFacts } from './route-drafts.ts';
import { routeDrafts } from './route-drafts.ts';
import { idleLane } from './idle-lane.ts';
import { routeMarks } from './route-marks.ts';
import { routePlan } from './route-plan.ts';
import { subtreeQuiet } from './subtree-quiet.ts';
import type { PartsOptions } from './turn-sources.ts';
import { turnSources } from './turn-sources.ts';
import { wakeQuestion } from './wake-question.ts';
import type { TallyWrite, TurnEnd, TurnTally } from './turn-tally.ts';

// A routed turn's end and a raised ask, written to the inboxes (ADR 0042 §§ 5, 19), each entry
// with its `routed` event in one transaction, emitted after it commits.

const { writesOf, operatorMessage, modeOf, sourcesOf, anySent } = turnSources;

type Writing = Pick<PartsOptions, 'inbox' | 'log' | 'emit' | 'newId' | 'reports'>;

// Each entry commits with its `routed` event and is emitted at once, so a later throw leaves
// nothing committed unbroadcast. A `batch` digest entry takes its child's batch tag (§ 6).
const write = (o: Writing, child: string, drafts: Drafts): void => {
  const add = (draft: Draft, id: string): void => {
    let routed: FluxEvent | null = null;
    const batch =
      draft.digest === 'batch' ? { batch: o.reports.batchOf(draft.manager, child) ?? 0 } : {};
    o.inbox.add({ ...draft, ...batch, id, child }, (s) => {
      const payload = { target: s.manager, entryId: s.id, kind: s.kind, waking: s.waking };
      routed = o.log.append(child, { type: 'routed', payload });
    });
    if (routed !== null) o.emit(routed);
  };
  const shared = o.newId();
  for (const copy of drafts.copies) add(copy, shared);
  for (const note of drafts.notes) add(note, o.newId());
};

// An in-scope manager's or the operator's write the turn took reached the session: its question
// is answered (§ 19). The operator's write also clears the session and its ancestors when it is
// sent (route-parts.ts); this catches one sent while a turn that then asked was still running,
// for the session only, since an ancestor that asked after the send asked something new.
const reachedBy = (o: PartsOptions, session: string, t: TurnTally): void => {
  const writes = writesOf(o, session, t);
  const reaching = writes.some((w) => {
    const send = o.reports.sendOf(session, w.seq);
    return w.operator || (send !== undefined && o.covers(send.manager, session));
  });
  if (reaching) routeMarks.reached(o.marks, o.tree(), session, false);
};

// A `chain` manager's own turn (manager-outcome.ts): its subtree and inbox as they stand now.
const managerFacts = (o: PartsOptions, tree: TreeIndex, session: string, sources: string[]) =>
  tree.get(session)?.chain === true
    ? {
        subtreeQuiet: subtreeQuiet.quiet(tree, o.inbox, session, o.quiet, { flush: o }),
        nothingDue: subtreeQuiet.nothingDue(o, session),
        gated: !sources.includes('operator'),
      }
    : null;

const untaken = (o: PartsOptions, session: string, t: TurnTally): TallyWrite[] => {
  const taken = writesOf(o, session, t);
  return t.writes.filter((w) => !taken.includes(w));
};

// § 22's idle lane for the turn (idle-lane.ts): whether it left a routed captain quiet.
const idleOf = (
  o: PartsOptions,
  session: string,
  t: TurnTally,
  f: Pick<TurnFacts, 'plan' | 'crash' | 'batchIdle'>,
) =>
  idleLane.check({
    ...f,
    chain: o.tree().get(session)?.chain === true,
    interrupted: t.interrupted,
    unconsumed: anySent(o, session, untaken(o, session, t)),
    held: o.quiet.held(session),
    tasks: o.quiet.tasks(session),
    batch:
      f.batchIdle ||
      (f.plan.kind === 'senders' &&
        f.plan.targets.every((m) => modeOf(o, session, t, m) === 'batch')),
  });

type Facts = TurnFacts & { check: ReturnType<typeof idleLane.check> };

const turnFacts = (o: PartsOptions, session: string, t: TurnTally, end: TurnEnd): Facts => {
  const provenance = sourcesOf(o, session, t);
  const tree = o.tree();
  const plan = routePlan.plan(tree, session, provenance, o.covers);
  const manager = managerFacts(o, tree, session, provenance);
  const completion = manager?.subtreeQuiet === true;
  // Asked before the turn's end settles what waits (`o.idle.ended`).
  const batchIdle = plan.kind === 'ancestor' && o.idle.pendingBatch(session);
  const check = idleOf(o, session, t, { plan, crash: end === 'crashed', batchIdle });
  return {
    check,
    batchIdle,
    idle: check?.quiet === true,
    plan,
    tally: t,
    provenance,
    crash: end === 'crashed',
    modeOf: (m) => modeOf(o, session, t, m),
    message: operatorMessage(o, session, t),
    judge: routeMarks.judge(o.marks, tree, session, {
      completion,
      wakeCarried: provenance.includes('wake') && wakeQuestion.carried(o.inbox, session),
    }),
    manager,
    armed: plan.kind === 'operator' && o.marks.has(plan.targets[0] ?? '', 'armed'),
  };
};

// A turn that was neither `operator`-only nor `self` (§§ 5, 6).
const ownTurn = (provenance: readonly string[]): boolean => {
  const sources = provenance.filter((s) => s !== 'self');
  return sources.length === 0 ? provenance.length === 0 : !sources.every((s) => s === 'operator');
};

// § 6: a turn that wasn't `operator`-only or `self` leaving a `chain` ancestor's whole subtree
// quiet makes the flush of that ancestor's queued progress entries due (digest-flush.ts).
const progressDue = (o: PartsOptions, session: string, provenance: readonly string[]): void => {
  if (!ownTurn(provenance)) return;
  const tree = o.tree();
  for (const a of tree.ancestors(session)) {
    const chain = tree.get(a)?.chain === true;
    const extra = { ending: session, flush: o };
    if (chain && subtreeQuiet.quiet(tree, o.inbox, a, o.quiet, extra)) o.inbox.progressDue(a);
  }
};

// A turn's outcome and the marks it leaves (route-marks.ts).
const turnEnd = (o: PartsOptions, session: string, t: TurnTally, end: TurnEnd): void => {
  reachedBy(o, session, t);
  const facts = turnFacts(o, session, t, end);
  const drafts = routeDrafts.turn(facts);
  write(o, session, drafts);
  progressDue(o, session, facts.provenance);
  // § 6's late completion judges a manager by its last such turn (late-completion.ts).
  if (facts.manager !== null && ownTurn(facts.provenance)) o.late.ended(session, drafts, t);
  // A `{self}` turn (§ 20's nudge or compaction) is no new work: what is pending stays.
  if (facts.plan.kind !== 'self') o.idle.ended(session, facts.check);
  routeMarks.kept(o.marks, o.tree(), session, { ...facts, drafts });
};

// An ask is routed as it is raised, by the running turn's sources.
const ask = (o: PartsOptions, session: string, t: TurnTally, payload: EventPayloads['ask']) => {
  const plan = routePlan.plan(o.tree(), session, sourcesOf(o, session, t), o.covers);
  write(o, session, routeDrafts.ask(plan, payload, operatorMessage(o, session, t)));
};

// The open turn's outcome as its end would route it now, writing nothing: the phone rule reads it
// at the field marshal's `turn.ended`, which the notifier judges before the router sees it (§ 13).
const outcome = (o: PartsOptions, session: string, t: TurnTally) =>
  routeDrafts.turn(turnFacts(o, session, t, 'idle')).outcome;

export const routeTurn: {
  turn: typeof turnEnd;
  ask: typeof ask;
  write: typeof write;
  outcome: typeof outcome;
} = { turn: turnEnd, ask, write, outcome };
