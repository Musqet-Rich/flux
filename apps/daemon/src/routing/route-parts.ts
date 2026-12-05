import type { EventPayloads, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { IdleWatch, Timer } from './idle-watch.ts';
import { idleWatch } from './idle-watch.ts';
import { lateCompletion } from './late-completion.ts';
import { openTasks } from './open-tasks.ts';
import type { PhoneParts } from './phone-parts.ts';
import { phoneParts } from './phone-parts.ts';
import type { Drafts } from './route-drafts.ts';
import { routeMarks } from './route-marks.ts';
import { routeTurn } from './route-turn.ts';
import type { PartsOptions } from './turn-sources.ts';
import { turnSources } from './turn-sources.ts';
import type { RowOf, TurnEnd, TurnTally } from './turn-tally.ts';
import { turnTally } from './turn-tally.ts';

// The router's moving parts (create-router.ts): a tally per session, each turn routed at its end
// (route-turn.ts), and the § 19 marks sends and answers settle (route-marks.ts). § 4's quiet test
// reads each session's open tasks (open-tasks.ts) and its operator hold (`held`, § 5), and § 22's idle
// lane raises a late `idle` (idle-watch.ts). The phone rule (phone-parts.ts) reads the open turns,
// and `judge` is that rule.

export interface PartsInput extends Omit<PartsOptions, 'quiet' | 'idle' | 'late'> {
  held: (session: string) => boolean;
  schedule: (run: () => void, ms: number) => Timer;
}

export interface Parts {
  observe: (event: KnownEvent) => void;
  write: (child: string, drafts: Drafts) => void;
  interrupted: (session: string) => void;
  limited: (session: string, since: number) => void;
  operatorWrote: (session: string, seq: number) => void;
  closed: (session: string) => void;
  // The session was archived or lost `chain` (§ 15): its late-completion record goes (§ 6).
  unrecord: (session: string) => void;
  // Something that kept the session active (a hold) has ended (idle-watch.ts `recheck`).
  quietChanged: (session: string) => void;
  // The session's process exited, `caused` by an interrupt or a close: its tasks go (§ 4).
  exited: (session: string, caused: boolean) => void;
  // A manager is about to close or `/clear` the session (idle-watch.ts `closing`).
  closing: (session: string, manager: string | null) => void;
  // The daemon started: § 6's late completion judges the turns recorded before it (§ 12).
  // `interrupted`: the sessions the restart caught mid-turn.
  started: (interrupted: readonly string[]) => void;
  // The daemon is stopping: § 22's waiting late `idle` survives the closes (idle-watch.ts).
  stopping: () => void;
  judge: PhoneParts['judge'];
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
  if (end === 'idle' || end === 'crashed') {
    routeTurn.turn(o, at.session, t, end);
    o.late.turnEnded(at.session);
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
  if (event.type === 'ask' && event.parent === undefined) {
    routeTurn.ask(o, session, t, event.payload);
  }
  if (event.type === 'ask.answered') answered(o, st, session, event.payload);
  if (event.type === 'manager.acted') st.phone.acted(event.payload);
  route(o, st, event, end);
  // The process is gone: nothing it was sent will be taken (turn-provenance.ts `discard`),
  // except a nudge sequence's held writes, which it delivers to the next process.
  if (event.type === 'session.state' && event.payload.state === 'ended') {
    t.writes = t.writes.filter((w) => w.deferred);
  }
  if (turnTally.empty(t)) st.tallies.delete(session);
  // A session at rest may have finished a campaign above it, or its own (§ 6's late completion).
  const state = event.type === 'session.state' ? event.payload.state : null;
  if (event.parent === undefined && (state === 'idle' || state === 'ended')) {
    o.late.progress.atRest(session);
    o.late.recheck(session);
  }
};

// § 4's quiet test and § 22's idle lane over the tallies.
const quietParts = (input: PartsInput, tallies: State['tallies']) => {
  const tasks = openTasks();
  const quiet = { held: input.held, tasks: (s: string) => tasks.counts(s, input.now()) };
  const write = (child: string, drafts: Drafts): void => {
    routeTurn.write(input, child, drafts);
  };
  // Between turns every write left is untaken; a nudge sequence's own rows, which a `{self}` turn
  // leaves in the tally, are not new work.
  const unconsumed = (s: string): boolean =>
    turnSources.anySent(input, s, tallies.get(s)?.writes ?? []);
  const watch = idleWatch({ ...input, probe: quiet, unconsumed, tasks, write });
  const late = lateCompletion({ ...input, probe: quiet, write, tasks });
  return { tasks, quiet, write, watch, late };
};

// What ended outside the event path: § 22's idle lane and § 6's late completion look again.
const quietCalls = ({
  tasks,
  watch,
  late,
}: ReturnType<typeof quietParts>): Pick<
  Parts,
  'quietChanged' | 'exited' | 'closing' | 'unrecord' | 'started' | 'stopping'
> => ({
  unrecord: (session) => {
    late.forget(session);
  },
  quietChanged: (session) => {
    watch.recheck(session);
    late.recheck(session);
  },
  exited: (session, caused) => {
    tasks.forget(session);
    watch.exited(session, caused);
    late.recheck(session);
  },
  closing: (session, manager) => {
    watch.closing(session, manager);
  },
  started: (interrupted) => {
    watch.resume();
    late.resume(interrupted);
  },
  stopping: () => {
    watch.stopping();
  },
});

// The idle lane sees every event even when routing one throws: it runs, then the original error
// goes on to be logged (create-router.ts). Should the lane throw too, its error is logged here,
// so the routing error is the one that goes on (slice gap G36).
const seen = (event: KnownEvent, routing: () => void, watch: Pick<IdleWatch, 'observe'>): void => {
  try {
    routing();
  } catch (error) {
    try {
      watch.observe(event);
    } catch (lane) {
      console.error(`flux daemon: session ${event.session}: idle lane failed: ${String(lane)}`);
    }
    throw error;
  }
  watch.observe(event);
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
  const lanes = quietParts(input, tallies);
  const { tasks, quiet, write, watch, late } = lanes;
  const o: PartsOptions = { ...input, quiet, idle: watch, late };
  const st: State = { tallies, ended, phone: phoneParts(o, tallies) };
  const { phone } = st;
  return {
    write,
    judge: phone.judge,
    observe: (event) => {
      seen(
        event,
        () => {
          tasks.observe(event, input.now());
          observe(o, st, event);
        },
        watch,
      );
    },
    ...quietCalls(lanes),
    ...tallyCalls(st),
    closed: (session) => {
      tallies.delete(session);
      ended.delete(session);
      tasks.forget(session);
      watch.forget(session);
      late.closed(session);
      // Also on a routing switch (router-override.ts), so the phone rule keeps nothing it half saw.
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
