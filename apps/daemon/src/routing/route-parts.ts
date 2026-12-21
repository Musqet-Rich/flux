import type { KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { openTasks } from './open-tasks.ts';
import type { PhoneParts } from './phone-parts.ts';
import { phoneParts } from './phone-parts.ts';
import { progressFlush } from './progress-flush.ts';
import type { Drafts } from './route-drafts.ts';
import { routeTurn } from './route-turn.ts';
import type { PartsOptions } from './turn-sources.ts';
import { turnSources } from './turn-sources.ts';
import type { RowOf, TurnEnd, TurnTally } from './turn-tally.ts';
import { turnTally } from './turn-tally.ts';

// The router's moving parts (create-router.ts): a tally per session, each turn routed at its end
// (route-turn.ts). § 4's quiet test reads each session's open tasks (open-tasks.ts) and its
// operator hold (`held`, § 5), for § 6's progress flush (progress-flush.ts). The phone rule
// (phone-parts.ts) reads the open turns, and `judge` is that rule.

export interface PartsInput extends Omit<PartsOptions, 'quiet' | 'progress'> {
  held: (session: string) => boolean;
}

export interface Parts {
  observe: (event: KnownEvent) => void;
  write: (child: string, drafts: Drafts) => void;
  interrupted: (session: string) => void;
  limited: (session: string, since: number) => void;
  operatorWrote: (session: string, seq: number) => void;
  closed: (session: string) => void;
  // The session's process exited: its tasks go (§ 4).
  exited: (session: string) => void;
  judge: PhoneParts['judge'];
  routedChild: PhoneParts['routedChild'];
}
// A top-level `msg.user` row read back from the log by its seq.
const rowOf =
  (o: PartsOptions, session: string): RowOf =>
  (seq) => {
    const [event] = o.log.read(session, seq - 1, 1).events;
    if (event === undefined || event.seq !== seq || !fluxEvent.isKnown(event)) return null;
    if (event.type !== 'msg.user' || event.parent !== undefined) return null;
    return { text: event.payload.text, deferred: event.payload.deferred === true };
  };

// Per session: its open turn's tally, and the seq that last ended a turn there, so a step limit
// marks only the turn it was armed over; and the phone rule, which reads the open turns.
interface State {
  tallies: Map<string, TurnTally>;
  ended: Map<string, number>;
  phone: PhoneParts;
}

const route = (o: PartsOptions, st: State, at: { session: string; seq: number }, end: TurnEnd) => {
  const t = st.tallies.get(at.session);
  if (t === undefined) return;
  if (end === 'idle' || end === 'crashed') {
    routeTurn.turn(o, at.session, t, end);
  }
  if (end === null) return;
  st.ended.set(at.session, at.seq);
  turnTally.reset(t, turnSources.foldsOf(o, at.session));
};

const observe = (o: PartsOptions, st: State, event: KnownEvent): void => {
  const { session } = event;
  const t = st.tallies.get(session) ?? turnTally.fresh();
  st.tallies.set(session, t);
  if (turnTally.dangling(t, event)) {
    // It ended just before the `turn.started` that found it open, so a limit armed between the
    // two still marks the new turn.
    const at = { session, seq: event.seq - 1 };
    route(o, st, at, turnTally.danglingEnd(t, rowOf(o, session)));
  }
  const end = turnTally.observe(t, event);
  if (event.type === 'manager.acted') st.phone.acted(event.payload);
  route(o, st, event, end);
  // The process is gone: nothing it was sent will be taken (turn-provenance.ts `discard`),
  // except a nudge sequence's held writes, which it delivers to the next process.
  if (event.type === 'session.state' && event.payload.state === 'ended') {
    t.writes = t.writes.filter((w) => w.deferred);
  }
  if (turnTally.empty(t)) st.tallies.delete(session);
  // A session at rest may have left a subtree above it quiet (§ 6's progress flush).
  const state = event.type === 'session.state' ? event.payload.state : null;
  if (event.parent === undefined && (state === 'idle' || state === 'ended')) {
    o.progress.atRest(session);
  }
};

// The calls that mark a session's open turn from outside the event path.
const tallyCalls = ({ tallies, ended }: State): Pick<Parts, 'interrupted' | 'limited'> => ({
  // Nothing sent is taken after an interrupt (turn-provenance.ts `interrupted`).
  interrupted: (session) => {
    const t = tallies.get(session);
    if (t === undefined) return;
    t.writes = [];
    if (t.open) t.interrupted = true;
  },
  // A nudge sequence's step limit killed the turn open since it was armed (`since`): it ends as
  // it stands. A turn that ended after that was the step's, so a later one is not marked.
  limited: (session, since) => {
    const t = tallies.get(session);
    if (t?.open === true && (ended.get(session) ?? 0) <= since) t.limited = true;
  },
});

export const routeParts = (input: PartsInput): Parts => {
  const tallies: State['tallies'] = new Map();
  const ended: State['ended'] = new Map();
  const tasks = openTasks();
  const quiet = { held: input.held, tasks: (s: string) => tasks.counts(s, input.now()) };
  const progress = progressFlush({ ...input, probe: quiet });
  const o: PartsOptions = { ...input, quiet, progress };
  const st: State = { tallies, ended, phone: phoneParts(o, tallies) };
  const { phone } = st;
  return {
    write: (child, drafts) => {
      routeTurn.write(o, child, drafts);
    },
    judge: phone.judge,
    routedChild: phone.routedChild,
    observe: (event) => {
      tasks.observe(event, input.now());
      observe(o, st, event);
    },
    ...tallyCalls(st),
    exited: (session) => {
      tasks.forget(session);
    },
    closed: (session) => {
      tallies.delete(session);
      ended.delete(session);
      tasks.forget(session);
      progress.forget(session);
      // Also on a routing switch (router-override.ts), so the phone rule keeps nothing it half saw.
      phone.forget(session);
    },
    operatorWrote: (session, seq) => {
      const found = tallies.get(session)?.writes.find((w) => w.seq === seq);
      if (found !== undefined) found.operator = true;
    },
  };
};
