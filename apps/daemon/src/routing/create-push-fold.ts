import type { PushMessage } from '../create-notifier.ts';
import { entryText } from './entry-text.ts';

// § 10's push folding (ADR 0042), box-wide: the first escalation pushes at once, and later ones
// within a minute of the last push are folded into one follow-up, sent a minute after it. Each
// message has already passed its own notify toggle (phone-entry.ts). A follow-up of one message
// is that message; of several, one push naming them all, typed `ask` when any is an ask (the
// operator must act), else their common type, else `notify`. Every path that takes an inbox entry
// to the phone goes through it: § 10's clocks and § 11's storm pushes (delivery), and § 15's
// override (the router).

export interface PushFold {
  // `push` is the sink in force at the call; the follow-up uses the latest one given.
  send: (push: (message: PushMessage) => Promise<void>, message: PushMessage) => void;
  // Sends any follow-up now. A `send` after it still folds as before (the router may push after
  // delivery stops), and its follow-up's timer is unref'd, so it never holds the process open.
  stop: () => void;
}

interface Clock {
  now: () => number;
  schedule: (run: () => void, ms: number) => { cancel: () => void };
}

// The clock and timers; real ones unless given.
export type PushFoldOptions = Partial<Clock>;

const realSchedule: Clock['schedule'] = (run, ms) => {
  const handle = setTimeout(run, Math.max(0, ms));
  handle.unref();
  return {
    cancel: () => {
      clearTimeout(handle);
    },
  };
};

const windowMs = 60_000;

const typeOf = (folded: readonly PushMessage[]): string => {
  if (folded.some((m) => m.type === 'ask')) return 'ask';
  const [first] = folded;
  return first !== undefined && folded.every((m) => m.type === first.type) ? first.type : 'notify';
};

// One push for what was folded. Asks go first, so the cap never cuts one off, and an `ask` push
// opens the session of its first ask.
const followUp = (folded: readonly PushMessage[]): PushMessage | null => {
  const ordered = [
    ...folded.filter((m) => m.type === 'ask'),
    ...folded.filter((m) => m.type !== 'ask'),
  ];
  const [first] = ordered;
  if (first === undefined || ordered.length === 1) return first ?? null;
  const lines = ordered.map((m) => m.summary).join('; ');
  const summary = entryText.clip(`${String(ordered.length)} more for you: ${lines}`);
  return { session: first.session, type: typeOf(ordered), summary };
};

interface State {
  lastAt: number | null;
  folded: PushMessage[];
  push: ((message: PushMessage) => Promise<void>) | null;
  timer: { cancel: () => void } | null;
}

// A push that fails (a `gone` endpoint after the services closed, at shutdown) is dropped here:
// the notifier logs its own failures, and nothing may reject unhandled.
const sendNow = (o: Clock, s: State, message: PushMessage): void => {
  s.lastAt = o.now();
  void s.push?.(message).catch(() => {});
};

const flush = (o: Clock, s: State): void => {
  s.timer = null;
  const message = followUp(s.folded);
  s.folded = [];
  if (message !== null) sendNow(o, s, message);
};

export const createPushFold = (given: PushFoldOptions = {}): PushFold => {
  const o: Clock = { now: given.now ?? Date.now, schedule: given.schedule ?? realSchedule };
  const s: State = { lastAt: null, folded: [], push: null, timer: null };
  return {
    send: (push, message) => {
      s.push = push;
      const at = o.now();
      if (s.timer === null && (s.lastAt === null || at - s.lastAt >= windowMs)) {
        sendNow(o, s, message);
        return;
      }
      s.folded.push(message);
      s.timer ??= o.schedule(
        () => {
          flush(o, s);
        },
        (s.lastAt ?? at) + windowMs - at,
      );
    },
    // The daemon is stopping: a follow-up still folded goes now, not lost with its timer.
    stop: () => {
      s.timer?.cancel();
      flush(o, s);
    },
  };
};
