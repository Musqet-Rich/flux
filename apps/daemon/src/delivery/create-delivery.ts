import type { FluxEvent, FluxSettings, HarnessKind, KnownEvent, RateWindow } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { routingGate } from '../routing/routing-gate.ts';
import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import type { InboxStore, WakeOutcome } from '../routing/create-inbox-store.ts';
import type { RideAlong, SessionSupervisor } from '../supervisor-types.ts';
import type { Storms, StormsOptions } from './create-storms.ts';
import { createStorms } from './create-storms.ts';
import type { Flush, HoldGate, Pace, Timer } from './delivery-pace.ts';
import { deliveryPace } from './delivery-pace.ts';
import { sendGate } from './send-gate.ts';
import type { Binding } from './wake-binding.ts';
import { wakeBinding } from './wake-binding.ts';
import { wakeRows } from './wake-rows.ts';

// Delivery (ADR 0042 §§ 7–8): moves a `chain` manager's queued entries into a wake. A queued
// waking entry starts it; digest entries ride along. The wake goes through the send gate
// (send-gate.ts) and § 7's pacing: the first waking entry waits 5 seconds so a burst lands
// together, and deliveries are at least 2 minutes apart, an operator turn on the manager counting
// as one (from its end, so no wake follows hard on a live conversation). One wake is in flight
// per manager, bound to the turn it starts (wake-binding.ts). The log reads, in order: the
// `wake` row, the wake text's `msg.user`, `running`, and that turn's `turn.started`, which lists
// the `msg.user` in `writes` like any write delivered as it arrives.
//
// Riding along (§ 7): an operator write to the manager that starts a turn of its own takes the
// queued entries with it, their wake text ahead of the operator's (the supervisor asks
// `rideAlong` as it logs the write), so the log reads `wake`, the operator's `msg.user` with only
// their text, `running`, and a `turn.started` naming both `operator` and `wake`, bound as above.
//
// Storms and the breaker (§ 11, create-storms.ts): a child in a storm has its waking entries
// demoted, flushed when its window ends; a paced wake that would be a manager's 25th in an hour
// trips its breaker instead, which shuts the send gate until the operator sends to it. A ride's
// `wake` row says `operator`, and no breaker count includes it. § 10's escalation runs beside them
// (create-escalation.ts), reading the `ask` and `rate_limit` events delivery sees.
//
// A digest flush that has become due (§ 6, routing/digest-flush.ts) starts a wake as a waking
// entry does, with the same pacing; a timer waits for the oldest `batch` digest to age out, and a
// session going idle pokes every `chain` manager above it (delivery-pace.ts `chainAbove`).
//
// An operator hold on the manager (§ 5, `hold`) pauses its wakes, except § 13 relays past a hold
// its send started, which also skip the 2-minute spacing (G28, delivery-pace.ts `pick`); its
// burst wait starts again when the hold ends. Riding along is unaffected.
//
// With the chain gate closed it reads nothing and sends nothing. With `routing: off`
// (routing-gate.ts) it sends nothing and starts no burst wait, though it still settles a wake turn
// in flight and tracks pacing and rate limits.
//
// Restarts (§ 12, settle-restart.ts): the deliveries pause set at a start shuts the send gate for
// every manager until the operator's first send to a `chain` manager, or "resume all".

// What a wake needs of the manager's supervisor.
export type WakeTarget = Pick<SessionSupervisor, 'send' | 'state' | 'unconsumed'>;

export interface DeliverySinks {
  emit: (event: FluxEvent) => void;
  supervisor: (record: SessionRecord) => WakeTarget;
  // The phone, for § 11's storm pushes and escalations.
  push?: (message: { session: string; type: string; summary: string }) => Promise<void>;
  // A breaker tripped or reset, so the tree rows' chips may have moved (§ 17).
  treeChanged?: () => void;
  chainGate?: boolean;
}

export interface Delivery {
  connect: (sinks: DeliverySinks) => void;
  observe: (event: FluxEvent) => void;
  // The operator interrupted the session's running turn (§ 7): a wake turn under way settles as
  // `interrupted`, and the interrupt counts as an operator turn for pacing.
  interrupted: (session: string) => void;
  // The operator wrote to the session: a turn it joins counts as theirs for pacing.
  operatorWrote: (session: string) => void;
  // The operator's write is about to start a turn on the session (§ 7, Riding along): its queued
  // entries go with it, moved to `in_flight` under a `wake` row logged now. Their wake text and
  // what settles them as failed should the write not reach the agent; null when nothing rides.
  rideAlong: (session: string) => RideAlong | null;
  // The session was archived or detached: a storm of its (§ 11) goes.
  forget: (session: string) => void;
  // A storm-demoted flush is due in the manager's inbox (§ 11), for § 6's "nothing due".
  stormDue: (manager: string) => boolean;
  // The operator switched routing (§ 15): no burst wait carries across the switch.
  switched: () => void;
  // An operator hold on the manager ended (§ 5): what it held back may go.
  holdEnded: (session: string) => void;
  // The operator tapped "release" on its row (`sessions.release`): a tripped breaker resets too.
  release: (session: string) => void;
  // Connected with the chain gate open.
  live: () => boolean;
  // § 12: lifts the deliveries pause, if set, and looks at every `chain` manager's inbox again.
  resumeAll: () => void;
  // Looks at every `chain` manager's inbox again, lifting nothing (a self-update's start).
  look: () => void;
  // The daemon is stopping: no timer fires and nothing more is sent.
  stop: () => void;
}

// The log, sessions and inbox come with the storms' options (create-storms.ts).
export interface DeliveryOptions extends StormsOptions {
  sessions: SessionStore;
  inbox: InboxStore;
  // Whether the operator has routing on (§ 15): off, nothing queued is delivered. The notify
  // toggles, for § 11's pushes.
  settings: { get: () => FluxSettings; getRouting: () => boolean };
  // § 6's digest flush (routing/digest-flush.ts `DigestFlush`); none never flushes.
  flush?: Flush;
  // The operator holds (§ 5, hold/hold-gate.ts); none holds nothing.
  hold?: HoldGate;
  // § 12's deliveries pause (restart-pause.ts); none never pauses.
  pause?: { paused: () => boolean; lift: () => boolean };
  now?: () => number;
  schedule?: (run: () => void, ms: number) => Timer;
}

const { firstWaitMs, maxDelayMs, spacingMs, realSchedule, forget, isConflict } = deliveryPace;

// The delivery's state: one `Pace` per manager, each harness's last `rate_limit` windows.
interface Core {
  log: DeliveryOptions['log'];
  sessions: SessionStore;
  inbox: InboxStore;
  settings: DeliveryOptions['settings'];
  flush: Flush;
  hold: HoldGate;
  now: () => number;
  schedule: (run: () => void, ms: number) => Timer;
  paces: Map<string, Pace>;
  limits: Map<HarnessKind, readonly RateWindow[]>;
  storms: Storms;
  pause: DeliveryOptions['pause'];
  sinks: DeliverySinks | null;
  stopped: boolean;
}

type Live = Core & { sinks: DeliverySinks };

// Delivery watches (binds and settles wakes, tracks rate limits and pacing) whenever the chain gate
// is open; it starts a wake only while routing is on too (§ 15), so a wake turn in flight when
// routing goes off still settles, and wakes resume when it comes back on.
const isOpen = (c: Core): c is Live => !c.stopped && c.sinks !== null && routingGate.open(c.sinks);

const routingOn = (c: Live): boolean => routingGate.on(c.sinks, c.settings);

const paceOf = (c: Core, manager: string): Pace => {
  const found = c.paces.get(manager) ?? deliveryPace.fresh();
  c.paces.set(manager, found);
  return found;
};

const { recordOf, wakeEvent, textOf } = wakeRows;

const later = (c: Core, manager: string, at: number): void => {
  const p = paceOf(c, manager);
  p.timer?.cancel();
  p.timer = c.schedule(
    () => {
      p.timer = null;
      poke(c, manager, true);
    },
    Math.min(at - c.now(), maxDelayMs),
  );
};

const settle = (c: Core, manager: string, b: Binding, outcome: WakeOutcome): void => {
  const p = paceOf(c, manager);
  if (p.binding !== b) return;
  p.binding = null;
  c.storms.settled(c.inbox.settle(manager, b.wakeSeq, outcome));
  poke(c, manager, false);
};

// Moves the entries to `in_flight` and binds them: the `wake` row commits with the move and is
// emitted before the supervisor logs the write that carries them, so the rows land in § 7's
// order. Null when none was still queued. The text is made inside the move, so a throw there
// rolls the row back, counting a failure against the entries still queued (§ 10's third failure
// escalates them, so a fault that blocks every wake still reaches the phone); an emit that throws
// once bound sends them back as failed, so no binding is left with nothing to settle it. `ride`:
// the entries go with the operator's write, which the `wake` row says.
const claim = (c: Live, manager: string, ids: string[], ride: boolean) => {
  const made: { wake: FluxEvent | null; text: string } = { wake: null, text: '' };
  try {
    c.inbox.start(manager, ids, (entries) => {
      made.text = textOf(c, manager, entries);
      made.wake = wakeEvent(c.log, manager, entries, ride);
      return made.wake.seq;
    });
  } catch (error) {
    c.inbox.failQueued(manager, ids);
    throw error;
  }
  const { wake, text } = made;
  if (wake === null) return null;
  const binding = wakeBinding.bind(wake.seq, ride);
  const p = paceOf(c, manager);
  p.binding = binding;
  p.firstAt = null;
  try {
    c.sinks.emit(wake);
  } catch (error) {
    settle(c, manager, binding, 'failed');
    throw error;
  }
  return { binding, text };
};

// A claim that throws is logged, never thrown on (into a timer, or the operator's write): null.
const tryClaim = (c: Live, manager: string, ids: string[], ride: boolean) => {
  try {
    return claim(c, manager, ids, ride);
  } catch (error) {
    console.error(`flux daemon: session ${manager}: no wake made: ${String(error)}`);
    return null;
  }
};

// A send refused with `conflict` puts its entries back without a failure, and gives back the
// pacing slot it took unless something has taken it since: nothing was sent. Any other rejection
// (a spawn that throws) is a failure. The slot is taken before the claim, so a claim that fails
// is retried only after the spacing, armed now since its timer has fired.
const deliver = (c: Live, manager: string, ids: string[], s: WakeTarget): void => {
  const p = paceOf(c, manager);
  const before = p.lastAt;
  p.lastAt = c.now();
  p.lastBy = null;
  const claimed = tryClaim(c, manager, ids, false);
  if (claimed === null) {
    poke(c, manager, false);
    return;
  }
  const { binding, text } = claimed;
  p.lastBy = binding;
  s.send(text, [], [], null, [], 'wake')
    .then((seq) => {
      binding.msgSeq = seq;
      return seq;
    })
    .catch((error: unknown) => {
      if (c.stopped) return;
      console.error(`flux daemon: session ${manager}: wake not sent: ${String(error)}`);
      const refused = isConflict(error);
      if (refused && p.lastBy === binding) p.lastAt = before;
      if (refused) c.storms.unadmit(manager);
      settle(c, manager, binding, refused ? 'refused' : 'failed');
    });
};

// The manager's queued entries but those held not deliverable (§ 20's folded failure push,
// `stuckExempt`), which wait for the exchange they were folded into to end.
const deliverable = (c: Core, manager: string) =>
  c.inbox.entries(manager, ['queued']).filter((e) => !e.stuckExempt);

// Every queued entry goes with the operator's write, waking or not, with no pacing or send gate:
// the operator is sending anyway. Not while a wake is in flight, nor to an archived or `down`
// manager. A ride that cannot be made is logged, and the operator's write goes alone. `failed`
// does nothing once the turn has started: the turn's own end settles the entries then.
const rideAlong = (c: Core, manager: string): RideAlong | null => {
  if (!isOpen(c) || !routingOn(c) || paceOf(c, manager).binding !== null) return null;
  const r = recordOf(c.sessions, manager);
  if (r?.chain !== true || r.archived || r.down === true) return null;
  const ids = deliverable(c, manager).map((e) => e.id);
  const claimed = ids.length === 0 ? null : tryClaim(c, manager, ids, true);
  if (claimed === null) return null;
  const { binding, text } = claimed;
  const failed = (): void => {
    if (!binding.started) settle(c, manager, binding, 'failed');
  };
  return { text, failed };
};

const gate = (c: Live, manager: string, at: number) => {
  const record = recordOf(c.sessions, manager);
  const supervisor = record === null ? null : c.sinks.supervisor(record);
  const verdict = sendGate.judge({
    record,
    state: supervisor?.state() ?? 'ended',
    unconsumed: supervisor?.unconsumed() ?? false,
    windows: (record === null ? undefined : c.limits.get(record.harness)) ?? [],
    paused: c.storms.paused(manager) || c.pause?.paused() === true,
    now: at,
  });
  return { verdict, supervisor };
};

// Delivers when everything allows it, else waits for a timer or the manager's next event. Only a
// timer delivers, so a wake is never sent from inside another event's emit.
const poke = (c: Core, manager: string, fromTimer: boolean): void => {
  const p = paceOf(c, manager);
  if (!isOpen(c) || p.binding !== null) return;
  // With routing off no burst wait runs on, so one begun before the switch never cuts short the
  // first wait after it.
  if (!routingOn(c)) {
    forget(p);
    return;
  }
  const queued = deliverable(c, manager);
  const flushing = c.flush.due(manager) || c.storms.flushDue(manager);
  if (!queued.some((e) => e.waking) && !flushing) {
    p.firstAt = null;
    const ages = c.flush.agesAt(manager);
    if (ages !== null) later(c, manager, ages);
    return;
  }
  const t = c.now();
  p.firstAt ??= t;
  const gather = p.firstAt + firstWaitMs;
  const due = Math.max(gather, (p.lastAt ?? -Infinity) + spacingMs);
  const pick = deliveryPace.pick(c.hold(manager, queued), { t, gather, due, flushing });
  if (pick.held) {
    p.firstAt = null;
    return;
  }
  const { verdict, supervisor } = gate(c, manager, t);
  if (!verdict.open) {
    if (verdict.until !== null) later(c, manager, verdict.until);
    return;
  }
  if (pick.ids === null || !fromTimer || supervisor === null) {
    later(c, manager, pick.at);
    return;
  }
  // The 25th paced wake in an hour trips the breaker instead (§ 11), which shuts the gate.
  if (!c.storms.admit(manager)) return;
  deliver(c, manager, pick.ids, supervisor);
};

// The operator is at the session: no wake until 2 minutes after this turn of theirs ends.
// Only for a live `chain` manager, so no other session gets a pace.
const operatorTurn = (c: Core, session: string): Pace | null => {
  if (!isOpen(c) || recordOf(c.sessions, session)?.chain !== true) return null;
  const p = paceOf(c, session);
  p.operatorTurn = true;
  p.lastAt = c.now();
  p.lastBy = null;
  return p;
};

const onManager = (c: Core, manager: string, event: KnownEvent): void => {
  const p = paceOf(c, manager);
  const ride = p.binding?.ride === true;
  const outcome = p.binding === null ? null : wakeBinding.observe(p.binding, event);
  if (outcome !== null && p.binding !== null) settle(c, manager, p.binding, outcome);
  // The process ended under a paced wake (not a ride) with no operator interrupt (`interrupted`,
  // `refused`) and no close (which ends nothing): the manager is `down` (§ 10), once its entries
  // are back.
  const ended = event.type === 'session.state' && event.payload.state === 'ended';
  if (outcome === 'failed' && ended && !ride) c.storms.down(manager);
  const answered = event.type === 'ask.answered' && event.payload.by === 'device';
  const operatorStart =
    event.type === 'turn.started' && event.payload.provenance?.includes('operator') === true;
  // An operator's answer carries the turn on as theirs (a manager's answer names `manager`).
  if (operatorStart || (answered && event.payload.manager === undefined)) operatorTurn(c, manager);
  const state = event.type === 'session.state' ? event.payload.state : null;
  const quiet = state === 'idle' || state === 'ended';
  if (p.operatorTurn && (event.type === 'turn.ended' || quiet)) {
    p.operatorTurn = false;
    p.lastAt = c.now();
    p.lastBy = null;
  }
  if (quiet) poke(c, manager, false);
};

const observe = (c: Core, event: FluxEvent): void => {
  if (!isOpen(c) || !fluxEvent.isKnown(event)) return;
  if (event.type === 'routed') {
    c.storms.routed(event.session, event.payload.target, event.payload.entryId);
    poke(c, event.payload.target, false);
  }
  const record = recordOf(c.sessions, event.session);
  if (event.type === 'rate_limit' && record !== null) {
    c.limits.set(record.harness, event.payload.windows);
  }
  if (record?.chain === true) onManager(c, event.session, event);
  c.storms.observe(event);
  // A child gone idle may have finished a batch, or made a progress flush due, in any `chain`
  // manager above it (§ 6): the router marks progress at the turn's end, before this idle.
  const state = event.type === 'session.state' ? event.payload.state : null;
  if (state === 'idle' || state === 'ended')
    for (const m of deliveryPace.chainAbove(c.sessions, record)) poke(c, m, false);
};

// What the storms (create-storms.ts) reach of the delivery once it has its sinks.
const stormEdges = (c: Core) => ({
  emit: (event: FluxEvent): void => c.sinks?.emit(event),
  poke: (manager: string): void => {
    poke(c, manager, false);
  },
  live: (): boolean => isOpen(c) && routingOn(c),
  changed: (): void => c.sinks?.treeChanged?.(),
  phone: c.sinks?.push ?? null,
  restartPaused: (): boolean => c.pause?.paused() === true,
});

const interrupted = (c: Core, session: string): void => {
  const b = operatorTurn(c, session)?.binding;
  if (b === null || b === undefined) return;
  if (b.started) b.interrupted = true;
  else b.cutShort = true;
};

// A storm's flush that came due while routing was off (§ 11) is looked at again, so it does not
// wait for the manager's next event; no other burst wait starts at the switch.
const switched = (c: Core): void => {
  for (const p of c.paces.values()) forget(p);
  for (const m of c.paces.keys()) if (c.storms.flushDue(m)) poke(c, m, false);
};

// An operator hold on a `chain` manager ended, or the operator released its row, which resets a
// tripped breaker too (§ 11): what was held back may go.
const holdCalls = (c: Core): Pick<Delivery, 'holdEnded' | 'release'> => {
  const managed = (session: string): boolean =>
    isOpen(c) && recordOf(c.sessions, session)?.chain === true;
  return {
    holdEnded: (session) => {
      if (managed(session)) poke(c, session, false);
    },
    release: (session) => {
      if (!managed(session)) return;
      c.storms.reset(session);
      poke(c, session, false);
    },
  };
};

// Every burst wait starts again from now and each `chain` manager is looked at.
const look = (c: Core): void => {
  for (const p of c.paces.values()) forget(p);
  for (const s of c.sessions.list()) if (s.chain === true) poke(c, s.session, false);
};

// § 12's deliveries pause lifts, if set: every stuck clock starts again from now, and the tree
// rows' chips move. Only the operator lifts it: a send to a `chain` manager, or "resume all".
const resumeAll = (c: Core): void => {
  if (!isOpen(c)) return;
  if (c.pause?.lift() === true) {
    c.storms.resumed();
    c.sinks.treeChanged?.();
  }
  look(c);
};

// The delivery's state from its options: the real clock and timers unless given.
const coreOf = (options: DeliveryOptions): Core => {
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? realSchedule;
  const { log, sessions, inbox, settings } = options;
  const storms = createStorms({ ...options, now, schedule });
  const flush = options.flush ?? deliveryPace.noFlush;
  const hold = options.hold ?? deliveryPace.noHold;
  const state = { paces: new Map(), limits: new Map(), sinks: null, stopped: false };
  const pause = options.pause;
  return { log, sessions, inbox, settings, flush, hold, now, schedule, storms, pause, ...state };
};

export const createDelivery = (options: DeliveryOptions): Delivery => {
  const c = coreOf(options);
  return {
    connect: (given) => {
      c.sinks = given;
      c.storms.connect(stormEdges(c));
    },
    observe: (event) => {
      observe(c, event);
    },
    interrupted: (session) => {
      interrupted(c, session);
    },
    // The operator's send resets the manager's tripped breaker (§ 11), and a send to any `chain`
    // manager lifts the deliveries pause (§ 12).
    operatorWrote: (session) => {
      if (isOpen(c)) c.storms.reset(session);
      operatorTurn(c, session);
      if (c.pause?.paused() === true && recordOf(c.sessions, session)?.chain === true) {
        resumeAll(c);
      }
    },
    rideAlong: (session) => rideAlong(c, session),
    stormDue: (manager) => c.storms.flushDue(manager),
    forget: (session) => {
      c.storms.forget(session);
    },
    switched: () => {
      switched(c);
    },
    ...holdCalls(c),
    live: () => isOpen(c),
    resumeAll: () => {
      resumeAll(c);
    },
    look: () => {
      if (isOpen(c)) look(c);
    },
    stop: () => {
      c.stopped = true;
      c.storms.stop();
      for (const p of c.paces.values()) p.timer?.cancel();
    },
  };
};
