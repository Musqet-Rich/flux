import type { EventPayloads, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { phoneRule } from './phone-rule.ts';
import type { PhoneJudge } from './phone-rule.ts';
import type { OpenTurn, PhoneRule } from './phone-verdict.ts';
import { relayMarks } from './relay-marks.ts';
import type { Drafts } from './route-drafts.ts';
import { routeMarks } from './route-marks.ts';
import { routeTurn } from './route-turn.ts';
import type { PartsOptions } from './turn-sources.ts';
import { turnSources } from './turn-sources.ts';
import type { RowOf, TurnEnd, TurnTally } from './turn-tally.ts';
import { turnTally } from './turn-tally.ts';

// The router's moving parts (create-router.ts): a tally per session, each turn routed at its end
// (route-turn.ts), and the § 19 marks sends and answers settle (route-marks.ts). The phone rule
// (phone-rule.ts) reads a session's open turn through `peek`, and `judge` is that rule.

export interface Parts {
  observe: (event: KnownEvent) => void;
  write: (child: string, drafts: Drafts) => void;
  interrupted: (session: string) => void;
  limited: (session: string, since: number) => void;
  operatorWrote: (session: string, seq: number) => void;
  closed: (session: string) => void;
  judge: PhoneRule;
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
  phone: PhoneJudge;
}

// An answer reached the session (§ 19); the operator's reaches its ancestors' questions too, and
// the phone rule's `asked`. A timeout, an abort, or a manager whose scope no longer covers the
// session reaches nobody.
const answered = (
  o: PartsOptions,
  st: State,
  session: string,
  p: EventPayloads['ask.answered'],
) => {
  if (p.by !== 'device') return;
  if (p.manager !== undefined && !o.covers(p.manager, session)) return;
  routeMarks.reached(o.marks, o.tree(), session, p.manager === undefined);
  if (p.manager === undefined) st.phone.reached(session);
};

const route = (o: PartsOptions, st: State, at: { session: string; seq: number }, end: TurnEnd) => {
  const t = st.tallies.get(at.session);
  if (t === undefined) return;
  if (end === 'idle' || end === 'crashed') routeTurn.turn(o, at.session, t, end);
  if (end === null) return;
  st.ended.set(at.session, at.seq);
  turnTally.reset(t, turnSources.foldsOf(o, at.session));
};

const peek = (o: PartsOptions, st: State, session: string): OpenTurn | null => {
  const t = st.tallies.get(session);
  if (t?.open !== true) return null;
  const sources = turnSources.sourcesOf(o, session, t);
  return { sources, notifies: t.notifies, outcome: () => routeTurn.outcome(o, session, t) };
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
  if (event.type === 'ask' && event.parent === undefined) {
    routeTurn.ask(o, session, t, event.payload);
  }
  if (event.type === 'ask.answered') answered(o, st, session, event.payload);
  if (event.type === 'manager.acted') {
    const by = peek(o, st, event.payload.actor)?.sources ?? null;
    relayMarks.sent(o.marks, o.tree(), event.payload, by);
  }
  route(o, st, event, end);
  // The process is gone: nothing it was sent will be taken (turn-provenance.ts `discard`),
  // except a nudge sequence's held writes, which it delivers to the next process.
  if (event.type === 'session.state' && event.payload.state === 'ended') {
    t.writes = t.writes.filter((w) => w.deferred);
  }
  if (turnTally.empty(t)) st.tallies.delete(session);
};

export const routeParts = (o: PartsOptions): Parts => {
  const st: State = {
    tallies: new Map(),
    ended: new Map(),
    phone: phoneRule({ ...o, peek: (session) => peek(o, st, session) }),
  };
  const { tallies, ended, phone } = st;
  return {
    write: (child, drafts) => {
      routeTurn.write(o, child, drafts);
    },
    judge: phone.judge,
    observe: (event) => {
      observe(o, st, event);
    },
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
    // Also on a routing switch (router-override.ts), so the phone rule keeps nothing it half saw.
    closed: (session) => {
      tallies.delete(session);
      ended.delete(session);
      phone.forget(session);
    },
    operatorWrote: (session, seq) => {
      routeMarks.reached(o.marks, o.tree(), session, true);
      phone.reached(session);
      const found = tallies.get(session)?.writes.find((w) => w.seq === seq);
      if (found !== undefined) found.operator = true;
    },
  };
};
