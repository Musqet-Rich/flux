import type { FluxSettings } from '@flux/protocol';

import type { PushMessage, PushTiming, ScheduledPush } from './create-notifier.ts';
import type { PendingPush, PushPendingStore } from './push-pending-store.ts';
import { quietHours } from './quiet-hours.ts';
import type { GiveBack } from './urgent-slots.ts';
import { urgentSlots } from './urgent-slots.ts';

// When a push the notifier judged goes out (ADR 0060 § 2). Urgent goes at once, always. Its limit,
// one per session per 10 minutes, is taken when the notify is logged (`urgentSlot`), so a further
// one is logged `demoted` as a plain `blocked` and judged as one. Progress goes at once, or is
// dropped in quiet hours or a mute. A "needs you" item goes at once while the operator is
// inactive; while they are active it waits `pushDelayMinutes` from its arrival. Either way a
// reminder follows an hour after it arrived, or an hour after its push when that hour has already
// passed. A push due in quiet hours or a mute waits for them to end and then goes once, its
// reminder counted from then. An item still waiting when the operator answers the ask, writes to
// its session, shows it on a device or archives it is dropped.
//
// The operator is active when, within `activeWindowMinutes`, a device wrote, a device had the app
// in the foreground, or a local script used the control socket. That is kept in memory only, so
// after a restart the operator is inactive. Waiting items are kept in `push_pending`, and one
// periodic tick sends the due ones, so an item due while the daemon was down goes out once at
// start.

export interface PushActivity {
  // A device wrote to the session (`agent.send` and the other session-acting RPCs).
  wrote: (session: string) => void;
  // A device shows the session (`presence.set`).
  seen: (session: string) => void;
  // A local script used the control socket (`script.send`, `script.wait`, `script.sessions`).
  scripted: () => void;
  // An ask was answered, or the session was archived.
  cancel: (session: string) => void;
}

export interface PushSchedule extends PushTiming, PushActivity {
  // Takes the session's urgent slot and returns what gives it back; null when it had one in the
  // last 10 minutes.
  urgentSlot: (session: string) => GiveBack | null;
  // Sends every waiting push that is due now.
  tick: () => Promise<void>;
  // Ticks once at once, then periodically until `stop`.
  start: () => void;
  stop: () => void;
}

export interface PushScheduleOptions {
  pending: PushPendingStore;
  settings: () => FluxSettings;
  // When a device last said the app was in the foreground (create-presence.ts).
  foregroundAt: () => number | null;
  send: (message: PushMessage) => Promise<void>;
  now?: () => number;
  // Calls `tick` periodically and returns what stops it; a test passes its own.
  every?: (tick: () => void) => () => void;
}

const minute = 60_000;
const reminderMs = 60 * minute;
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

// The item after its push at `at`: its reminder an hour after it arrived, or an hour after this
// push when that is no longer in the future (a push held past it by `pushDelayMinutes` above 60,
// or due while the daemon was down) or when quiet hours held it (ADR 0060 § 3.1); none after a
// reminder, so a reminder reached late at start still goes, once. A box push (a negative seq,
// box-push.ts) gets no reminder: it is a notice, not an item waiting on the operator.
const afterPush = (item: PendingPush, at: number): PendingPush | null => {
  if (item.step === 'reminder' || item.seq < 0) return null;
  const fromArrival = item.arrived + reminderMs;
  const due = item.step === 'held' || fromArrival <= at ? at + reminderMs : fromArrival;
  return { ...item, step: 'reminder', due };
};

interface State {
  o: PushScheduleOptions;
  now: () => number;
  // The last device write or script verb, epoch ms.
  acted: number | null;
}

const active = (s: State, settings: FluxSettings, at: number): boolean => {
  const window = (settings.activeWindowMinutes ?? 0) * minute;
  const last = Math.max(s.acted ?? -Infinity, s.o.foregroundAt() ?? -Infinity);
  return at - last < window;
};

const send = (s: State, message: PushMessage): Promise<void> => s.o.send(message).catch(failed);

// A "needs you" item: written before it is sent, so a restart never sends it twice.
const needs = (s: State, push: ScheduledPush, settings: FluxSettings): Promise<void> => {
  const at = s.now();
  const delay = (settings.pushDelayMinutes ?? 0) * minute;
  const hold = delay > 0 && active(s, settings, at);
  const quiet = quietHours(settings, at);
  if (hold || quiet) {
    // Due now but in quiet hours: held from the start, so its reminder counts from when it goes.
    // One delayed by `pushDelayMinutes` is marked held only if its due tick is still quiet.
    const step = hold ? 'push' : 'held';
    s.o.pending.put({ ...push, arrived: at, due: hold ? at + delay : at, step });
    return Promise.resolve();
  }
  const next = afterPush({ ...push, arrived: at, due: at, step: 'push' }, at);
  if (next !== null) s.o.pending.put(next);
  return send(s, push.message);
};

const offer = (s: State, push: ScheduledPush): Promise<void> => {
  const settings = s.o.settings();
  if (push.cls === 'urgent') return send(s, push.message);
  if (push.cls === 'needs') return needs(s, push, settings);
  return quietHours(settings, s.now()) ? Promise.resolve() : send(s, push.message);
};

// Each due item goes, moved on to its next step first; in quiet hours a first push is marked held
// instead, so its reminder counts from when it goes.
const tick = async (s: State): Promise<void> => {
  const at = s.now();
  const quiet = quietHours(s.o.settings(), at);
  const sends: Promise<void>[] = [];
  for (const item of s.o.pending.due(at)) {
    if (quiet) {
      if (item.step === 'push') s.o.pending.put({ ...item, step: 'held' });
      continue;
    }
    const next = afterPush(item, at);
    if (next === null) s.o.pending.drop(item.session, item.seq);
    else s.o.pending.put(next);
    sends.push(send(s, item.message));
  }
  await Promise.all(sends);
};

// A periodic tick's failure is logged; the next tick tries again.
const run = (s: State): void => {
  tick(s).catch(failed);
};

export const createPushSchedule = (o: PushScheduleOptions): PushSchedule => {
  const s: State = { o, now: o.now ?? Date.now, acted: null };
  const slots = urgentSlots(s.now);
  const cancel = (session: string): void => {
    o.pending.dropSession(session);
  };
  let stop: (() => void) | null = null;
  return {
    offer: (push) => offer(s, push),
    urgentSlot: slots.take,
    cancel,
    wrote: (session) => {
      s.acted = s.now();
      cancel(session);
    },
    seen: cancel,
    scripted: () => {
      s.acted = s.now();
    },
    tick: () => tick(s),
    start: () => {
      run(s);
      stop ??= (o.every ?? interval)(() => {
        run(s);
      });
    },
    stop: () => {
      stop?.();
      stop = null;
    },
  };
};
