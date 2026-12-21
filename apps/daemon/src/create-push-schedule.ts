import type { FluxSettings } from '@flux/protocol';

import type { PushMessage, PushTiming, ScheduledPush } from './create-notifier.ts';
import type { PendingPush, PushPendingStore } from './push-pending-store.ts';
import { quietHours } from './quiet-hours.ts';
import type { GiveBack, PushSlots } from './push-slots.ts';
import { pushSlots } from './push-slots.ts';

// When a push the notifier judged goes out (ADR 0060 § 2 as ADR 0061 amends it). Urgent goes at
// once, always. Its limit, one per session per 10 minutes, is taken when the notify is logged
// (`urgentSlot`), so a further one is logged `demoted` and judged as a plain push. A plain push
// (an agent's `push: true`, ADR 0061 § 1.4) is taken the same way (`pushSlot`): one per session
// per 5 minutes, only while `notifyOnAsk` is on and the session is no routed child (ADR 0042
// § 22), so a notify logged `push` is one that will go, at once or when quiet hours or a mute
// end; any other is logged `notPushed`. Inside quiet hours or a mute no plain slot is taken, as
// the session's held push is replaced by the next, unless the session rang in the last 5 minutes
// (then `notPushed`); a held agent push stamps the slot when it goes. Both limits are kept in
// memory, so a restart resets them.
// Progress goes at once, or is dropped in quiet hours or a mute. A "needs you" push (an agent's
// `push: true`, or one of the box's own notices) goes at once; one due in quiet hours or a mute
// is held and goes once they end. A session holds at most one: a later one replaces it, so an
// agent looping through the night rings once in the morning. A held push is dropped when the
// operator answers the ask, writes to its session, shows it on a device or archives it. No push
// is reminded (ADR 0061 § 3.2).
//
// Held pushes are kept in `push_pending`, and one periodic tick sends the due ones, so a push held
// while the daemon was down goes out once at start. A `push` or `reminder` row left by an older
// build, which no agent chose, is dropped unsent, and of its `held` rows only a session's latest
// goes.

export interface PushActivity {
  // The session's held push is dropped: an ask was answered, a device wrote to the session
  // (`agent.send` and the other session-acting RPCs) or shows it (`presence.set`), or the session
  // was archived.
  cancel: (session: string) => void;
}

export interface PushSchedule extends PushTiming, PushActivity {
  // Takes the session's urgent slot and returns what gives it back; null when it had one in the
  // last 10 minutes.
  urgentSlot: (session: string) => GiveBack | null;
  // The same for a plain push, one per 5 minutes; null too while `notifyOnAsk` is off or the
  // session is a routed child, when no slot is taken.
  pushSlot: (session: string) => GiveBack | null;
  // Whether a "needs you" push offered now is held, not sent: quiet hours or a mute.
  holding: () => boolean;
  // Sends every waiting push that is due now.
  tick: () => Promise<void>;
  // Ticks once at once, then periodically until `stop`.
  start: () => void;
  stop: () => void;
}

export interface PushScheduleOptions {
  pending: PushPendingStore;
  settings: () => FluxSettings;
  send: (message: PushMessage) => Promise<void>;
  // Whether the session has a live `chain` ancestor with routing on (create-router.ts); none when
  // absent.
  routedChild?: (session: string) => boolean;
  now?: () => number;
  // Calls `tick` periodically and returns what stops it; a test passes its own.
  every?: (tick: () => void) => () => void;
}

const minute = 60_000;
const urgentGapMs = 10 * minute;
const pushGapMs = 5 * minute;
const tickMs = 30_000;

const interval = (tick: () => void): (() => void) => {
  const id = setInterval(tick, tickMs);
  id.unref();
  return () => {
    clearInterval(id);
  };
};

const failed = (error: unknown): void => {
  console.error(`flux daemon: push schedule: ${String(error)}`);
};

interface State {
  o: PushScheduleOptions;
  now: () => number;
}

const send = (s: State, message: PushMessage): Promise<void> => s.o.send(message).catch(failed);

// A "needs you" push goes at once; in quiet hours or a mute it is written held, due now, in place
// of any the session held, and the first tick after they end sends it.
const needs = (s: State, push: ScheduledPush, settings: FluxSettings): Promise<void> => {
  const at = s.now();
  if (!quietHours(settings, at)) {
    // A live agent push supersedes the agent's held one the next tick would send after it; a
    // held box notice stays.
    if (push.chosen === true) s.o.pending.dropChosen(push.session);
    return send(s, push.message);
  }
  s.o.pending.dropSession(push.session);
  s.o.pending.put({ ...push, arrived: at, due: at, step: 'held' });
  return Promise.resolve();
};

const offer = (s: State, push: ScheduledPush): Promise<void> => {
  const settings = s.o.settings();
  if (push.cls === 'urgent') {
    // Even in quiet hours: an older held push of the agent's never rings after it.
    s.o.pending.dropChosen(push.session);
    return send(s, push.message);
  }
  if (push.cls === 'needs') return needs(s, push, settings);
  return quietHours(settings, s.now()) ? Promise.resolve() : send(s, push.message);
};

// The later of two held rows of a session: the later arrival, then the higher seq.
const later = (a: PendingPush, b: PendingPush): boolean =>
  a.arrived > b.arrived || (a.arrived === b.arrived && a.seq > b.seq);

// Outside quiet hours and a mute each due item is dropped, then sent, so a restart never sends it
// twice. One `held` row per session goes, its latest by arrival, since an older build kept one
// per item; the rest, and an older build's `push` or `reminder` row, are dropped unsent. A push
// the agent chose (`chosen`), sent so, stamps the session's plain slot, so it counts towards the
// 5-minute limit like one that went at once; a box notice ("everything has stopped" included,
// though it carries its turn's seq) stamps nothing.
const tick = async (s: State, plain: PushSlots): Promise<void> => {
  const at = s.now();
  if (quietHours(s.o.settings(), at)) return;
  const latest = new Map<string, PendingPush>();
  for (const item of s.o.pending.due(at)) {
    s.o.pending.drop(item.session, item.seq);
    const kept = latest.get(item.session);
    if (item.step === 'held' && (kept === undefined || later(item, kept))) {
      latest.set(item.session, item);
    }
  }
  const sends = [...latest.values()].map((item) => {
    if (item.chosen === true) plain.stamp(item.session);
    return send(s, item.message);
  });
  await Promise.all(sends);
};

// A periodic tick's failure is logged; the next tick tries again.
const run = (s: State, plain: PushSlots): void => {
  tick(s, plain).catch(failed);
};

export const createPushSchedule = (o: PushScheduleOptions): PushSchedule => {
  const s: State = { o, now: o.now ?? Date.now };
  const urgent = pushSlots(s.now, urgentGapMs);
  const plain = pushSlots(s.now, pushGapMs);
  const cancel = (session: string): void => {
    o.pending.dropSession(session);
  };
  let stop: (() => void) | null = null;
  return {
    offer: (push) => offer(s, push),
    urgentSlot: urgent.take,
    pushSlot: (session) => {
      const settings = o.settings();
      if (!settings.notifyOnAsk || o.routedChild?.(session) === true) return null;
      // A push held by quiet hours or a mute takes no slot: a later one replaces it, so the ring
      // when they end carries the newest text, and stamps the slot then. One that would ring
      // within 5 minutes of the last goes to the feed only.
      if (!quietHours(settings, s.now())) return plain.take(session);
      return plain.holds(session) ? null : () => {};
    },
    cancel,
    holding: () => quietHours(o.settings(), s.now()),
    tick: () => tick(s, plain),
    start: () => {
      run(s, plain);
      stop ??= (o.every ?? interval)(() => {
        run(s, plain);
      });
    },
    stop: () => {
      stop?.();
      stop = null;
    },
  };
};
