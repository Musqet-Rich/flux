import type { Ephemeral, FluxEvent, Wire } from '@flux/protocol';
import { base64url, fluxEvent } from '@flux/protocol';

import type { IdleNote } from './context-pushes.ts';
import type { PushStore } from './create-push-store.ts';
import type { ReplyPush } from './operator-reply.ts';
import { operatorReply } from './operator-reply.ts';
import { parseReport } from './routing/parse-report.ts';
import type { PhoneRule, PhoneVerdict } from './routing/phone-verdict.ts';
import type { VapidKeys } from './web-push/vapid-token.ts';
import { sendPush } from './web-push/send-push.ts';

// Decides which events reach the operator's lock screen (architecture.md § Notifications): an
// ask, a done/blocked notify, and a session going idle after running. Sends to every
// subscription, forgets the dead ones, never throws into the event path. It is the single judge
// (ADR 0042 § 13): an event qualifies whether or not any subscription exists, and the caller
// stamps `alert` on its live frame from the same answer, so a device rings exactly when the box
// would push. With routing on, the router's phone rule (routing/phone-rule.ts) may overrule the
// flat rule for a session in a tree. A turn that answered the operator's own message has its idle
// carry the reply instead (ADR 0049, operator-reply.ts), unless a device shows that session.
// Each push has a class (ADR 0060 § 1): urgent, "needs you" or progress. The notifier decides it
// and whether the toggles let it through; the push schedule (create-push-schedule.ts) decides
// when it goes out. `notifyOnAsk` gates "needs you", `notifyOnDone` and `notifyOnIdle` progress,
// and nothing gates urgent.

// Whether the event qualified, and the push under way when it did.
export interface Judgement {
  alert: boolean;
  sent: Promise<void>;
}

export interface Notifier {
  // Judges at once, before the caller broadcasts the event; the push itself completes later.
  notify: (event: FluxEvent) => Judgement;
  // A push that is not an event's, such as `context-red` (create-context-tracker.ts), sent as
  // given; the caller has already applied its own rule for whether to send.
  push: (message: PushMessage) => Promise<void>;
  // An ephemeral's live frame: a `session.context` frame the tracker marked `ring: true` (it
  // pushed for it, ADR 0042 § 20) carries the same `alert` stamp as an event worth a push.
  ephemeralFrame: (data: Ephemeral) => Wire;
  // base64url of the raw VAPID public key, handed to devices in `hello`.
  vapidPublicKey: string;
}

// Which of the three triggers the operator wants; consulted per event so a settings change
// applies at once.
export type NotifyKind = 'ask' | 'idle' | 'done';

// ADR 0060 § 1's classes: urgent goes at once, always; "needs you" waits while the operator is
// active, and in quiet hours or a mute; progress goes at once or not at all.
export type PushClass = 'urgent' | 'needs' | 'progress';

// One push as the notifier judged it, keyed by the event that raised it.
export interface ScheduledPush {
  session: string;
  seq: number;
  cls: PushClass;
  message: PushMessage;
}

// When a push goes out (create-push-schedule.ts); absent, every push goes at once.
export interface PushTiming {
  offer: (push: ScheduledPush) => Promise<void>;
  // An ask of the session was answered: its waiting pushes go (ADR 0060 § 2.5).
  cancel: (session: string) => void;
}

export interface NotifierOptions {
  push: PushStore;
  subject: string;
  enabled?: (kind: NotifyKind) => boolean;
  // A line added to a session's idle push, once, such as the context size of a red crossing in
  // the turn (create-context-tracker.ts). A forced one is sent even with idle pushes off: it
  // carries a push folded into this one (ADR 0042 § 20).
  idleNote?: (session: string) => IdleNote | null;
  // ADR 0042 § 13's rules for a routed box; flat for every event when absent.
  rule?: PhoneRule;
  // Whether the session's running turn answers the operator's own message, read at its
  // `turn.ended`: its reply is its status (ADR 0049). Absent, no turn does.
  answering?: (session: string) => boolean;
  // Whether a device shows the session now (`presence.set`): its reply needs no push.
  viewing?: (session: string) => boolean;
  timing?: PushTiming;
  fetch?: typeof fetch;
  // The clock for the per-session urgent limit (ADR 0060 § 4); `Date.now` when absent.
  now?: () => number;
}

// `type` is an event type, or a push type of its own (`context-red`); an older service worker
// shows an unknown one under its default title.
export interface PushMessage {
  session: string;
  type: string;
  summary: string;
}

// A push and its class.
interface Pushed {
  message: PushMessage;
  cls: PushClass;
}

const text = new TextEncoder();

// A `done` or `info` whose `needs:` is not `none` (ADR 0047's parse) asks for the operator.
const asksFor = (summary: string): boolean => {
  const report = parseReport(summary);
  return report !== null && !report.needsNone;
};

// An operator turn's reply at its idle (ADR 0049): a question, as an ask, is "needs you" under
// `notifyOnAsk`; any other reply is progress under `notifyOnDone`, as the `done` it stands for;
// null when its toggle is off, leaving the idle to today's rule. Its idle's note rides on it.
const replyMessage = (
  session: string,
  reply: ReplyPush,
  note: IdleNote | null,
  enabled: (kind: NotifyKind) => boolean,
): Pushed | null => {
  if (!enabled(reply.question ? 'ask' : 'done')) return null;
  const summary = note === null ? reply.summary : `${reply.summary} ${note.text}`;
  const message = { session, type: reply.question ? 'ask' : 'notify', summary };
  return { message, cls: reply.question ? 'needs' : 'progress' };
};

// A notify's push: a `blocked` (urgent is judged before this) and a report whose `needs:` is not
// `none` are "needs you"; any other `done` is progress; any other `info` is not pushed.
const notifyPush = (
  session: string,
  payload: { level: 'info' | 'done' | 'blocked'; summary: string },
  enabled: (kind: NotifyKind) => boolean,
): Pushed | null => {
  const message = { session, type: 'notify', summary: payload.summary };
  if (payload.level === 'blocked' || asksFor(payload.summary)) {
    return enabled('ask') ? { message, cls: 'needs' } : null;
  }
  return payload.level === 'done' && enabled('done') ? { message, cls: 'progress' } : null;
};

// Returns the message to push for this event, or null when it is not worth a notification.
const messageFor = (
  event: FluxEvent,
  wasRunning: (session: string) => boolean,
  enabled: (kind: NotifyKind) => boolean,
  idleNote: (session: string) => IdleNote | null,
): Pushed | null => {
  if (!fluxEvent.isKnown(event)) return null;
  const base = { session: event.session, type: event.type };
  if (event.type === 'ask') {
    return enabled('ask')
      ? { message: { ...base, summary: event.payload.question }, cls: 'needs' }
      : null;
  }
  if (event.type === 'notify') return notifyPush(event.session, event.payload, enabled);
  if (
    event.type === 'session.state' &&
    event.payload.state === 'idle' &&
    wasRunning(event.session)
  ) {
    // Taken whether or not the push is sent, so a note never rides a later turn's idle push.
    const note = idleNote(event.session);
    if (!enabled('idle') && note?.force !== true) return null;
    const summary = note === null ? 'Agent finished' : `Agent finished. ${note.text}`;
    return { message: { ...base, summary }, cls: 'progress' };
  }
  return null;
};

type RuledPush = Extract<PhoneVerdict, { kind: 'push' }>;

// A routed push's class: an escalation is "needs you" under `notifyOnAsk` (`always`: whatever the
// toggles say), unless it stands for an idle or a plain report, which is progress under
// `notifyOnIdle` or `notifyOnDone`: a plain `done` reaches the feed only by default.
const ruledClass = ({ on, progress }: RuledPush): PushClass =>
  on !== 'always' && (progress === true || on.every((kind) => kind === 'idle'))
    ? 'progress'
    : 'needs';

const ruledOn = (verdict: RuledPush, enabled: (kind: NotifyKind) => boolean): boolean => {
  const { on } = verdict;
  if (on === 'always') return true;
  return ruledClass(verdict) === 'needs' ? enabled('ask') : on.some((kind) => enabled(kind));
};

// The message for an event the phone rule judged, under the same toggles. A muted idle still
// takes its note, and a forced one is still sent: it carries a push folded into it (§ 20). A
// push of the idle's kind carries the note itself.
const ruledFor = (
  event: FluxEvent,
  verdict: Exclude<PhoneVerdict, { kind: 'flat' }>,
  wasRunning: boolean,
  enabled: (kind: NotifyKind) => boolean,
  idleNote: (session: string) => IdleNote | null,
): Pushed | null => {
  const { session } = event;
  if (verdict.kind === 'push') {
    const { message } = verdict;
    // A push standing in for the idle's (a relay's end) takes the idle's note now, so the idle
    // after it never sends a forced one again.
    const note = message.type === 'session.state' ? idleNote(session) : null;
    if (!ruledOn(verdict, enabled) && note?.force !== true) return null;
    const summary = note === null ? message.summary : `${message.summary}. ${note.text}`;
    return { message: { session, type: message.type, summary }, cls: ruledClass(verdict) };
  }
  const idle = fluxEvent.isKnown(event) && event.type === 'session.state';
  if (!idle || event.payload.state !== 'idle' || !wasRunning) return null;
  const note = idleNote(session);
  if (note?.force !== true) return null;
  const summary = `Agent finished. ${note.text}`;
  return { message: { session, type: event.type, summary }, cls: 'progress' };
};

interface Judges {
  rule: PhoneRule;
  enabled: (kind: NotifyKind) => boolean;
  idleNote: (session: string) => IdleNote | null;
  // Whether the session may ring urgent now, counting it when it may (`urgentLimit`).
  urgentAllowed: (session: string) => boolean;
}

// The idle's note, taken once however many judges ask for it.
const takenOnce = (idleNote: Judges['idleNote']): Judges['idleNote'] => {
  let taken: { note: IdleNote | null } | null = null;
  return (session) => {
    taken ??= { note: idleNote(session) };
    return taken.note;
  };
};

// An urgent `blocked` (ADR 0060 § 4) is pushed whatever the toggles or the phone rule say; its
// flag counts only when it is exactly `true`.
const urgentOf = (event: FluxEvent): Pushed | null => {
  if (!fluxEvent.isKnown(event) || event.type !== 'notify') return null;
  const { level, summary, urgent } = event.payload;
  if (level !== 'blocked' || urgent !== true) return null;
  return { message: { session: event.session, type: 'notify', summary }, cls: 'urgent' };
};

const urgentGapMs = 10 * 60_000;

// One urgent push per session per 10 minutes (ADR 0060 § 4), kept in memory: whether the session
// may ring urgent at this moment, counting it when it may. Entries older than the gap are pruned
// at each check, so the map holds only the sessions that rang in the last 10 minutes.
const urgentLimit = (now: () => number): ((session: string) => boolean) => {
  const rang = new Map<string, number>();
  return (session) => {
    const at = now();
    for (const [key, when] of rang) if (at - when >= urgentGapMs) rang.delete(key);
    if (rang.has(session)) return false;
    rang.set(session, at);
    return true;
  };
};

// The push an event is worth, and the phone rule's verdict on it. An urgent `blocked` within the
// session's limit goes first, whatever the verdict: urgent overrides even a routed child's mute
// (ADR 0042 § 22). Past the limit it is judged exactly as a plain `blocked`, through the phone
// rule's verdict, so a routed child's is muted (the feed's marker that it was demoted comes in a
// later slice). An operator turn's reply at its idle (`reply`, judged eligible at the turn's end)
// goes next, whatever the idle's own verdict: the `{self}` turns that may run before it mute their
// idle for the field marshal. When its toggles keep it back, the idle is judged as without it: the
// phone rule's, or today's when the rule leaves it flat.
const pushFor = (event: FluxEvent, was: boolean, j: Judges, reply: ReplyPush | null) => {
  const verdict: PhoneVerdict = fluxEvent.isKnown(event) ? j.rule(event) : { kind: 'flat' };
  const urgent = urgentOf(event);
  if (urgent !== null && j.urgentAllowed(event.session)) return { pushed: urgent, verdict };
  const idleNote = takenOnce(j.idleNote);
  const told =
    reply === null || !was
      ? null
      : replyMessage(event.session, reply, idleNote(event.session), j.enabled);
  if (told !== null) return { pushed: told, verdict };
  const pushed =
    verdict.kind === 'flat'
      ? messageFor(event, () => was, j.enabled, idleNote)
      : ruledFor(event, verdict, was, j.enabled, idleNote);
  return { pushed, verdict };
};

const isAnswered = (event: FluxEvent): boolean =>
  fluxEvent.isKnown(event) && event.type === 'ask.answered';

const isIdle = (event: FluxEvent): boolean =>
  fluxEvent.isKnown(event) && event.type === 'session.state' && event.payload.state === 'idle';

// The notifier's failures go to the console: nothing in the event path may see them.
const failed = (error: unknown): void => {
  console.error(`flux daemon: notifier: ${String(error)}`);
};

// A context frame the tracker marked `ring: true` carries the stamp; no other ephemeral does.
const ephemeralFrame = (data: Ephemeral): Wire =>
  data.type === 'session.context' && data.ring === true
    ? { kind: 'ephemeral', data, alert: true }
    : { kind: 'ephemeral', data };

// Whether each session was running before this event, keeping track as events come.
const runningTracker = (): ((event: FluxEvent) => boolean) => {
  const running = new Set<string>();
  return (event) => {
    const was = running.has(event.session);
    if (fluxEvent.isKnown(event) && event.type === 'session.state') {
      if (event.payload.state === 'running') running.add(event.session);
      else running.delete(event.session);
    }
    return was;
  };
};

// Sends one push to every subscription, forgetting the dead ones.
const sender = (options: NotifierOptions, vapid: VapidKeys) => {
  const fetchOption = options.fetch === undefined ? {} : { fetch: options.fetch };
  return async (message: PushMessage): Promise<void> => {
    const payload = text.encode(JSON.stringify(message));
    await Promise.all(
      options.push.all().map(async (target) => {
        const outcome = await sendPush({
          target,
          payload,
          vapid,
          subject: options.subject,
          ...fetchOption,
        });
        if (outcome === 'gone') options.push.remove(target.endpoint);
      }),
    );
  };
};

export const createNotifier = async (options: NotifierOptions): Promise<Notifier> => {
  const vapid: VapidKeys = await options.push.vapid();
  const enabled = options.enabled ?? ((): boolean => true);
  const idleNote = options.idleNote ?? ((): null => null);
  const rule = options.rule ?? ((): PhoneVerdict => ({ kind: 'flat' }));
  const replies = operatorReply(options.answering ?? ((): boolean => false));
  const viewing = options.viewing ?? ((): boolean => false);
  const send = sender(options, vapid);
  const timing: PushTiming = options.timing ?? {
    offer: (pushed) => send(pushed.message),
    cancel: () => {},
  };
  const track = runningTracker();
  const judges: Judges = {
    rule,
    enabled,
    idleNote,
    urgentAllowed: urgentLimit(options.now ?? Date.now),
  };
  return {
    vapidPublicKey: base64url.encode(vapid.publicKey),
    // A failure to judge or to send is logged, never thrown into the event path: the event is
    // still broadcast, unstamped when it could not be judged.
    notify: (event) => {
      try {
        const was = track(event);
        // Taken at every idle, so a reply never rides a later one; none for a session in view.
        const taken = isIdle(event) ? replies.take(event.session) : null;
        const reply = taken !== null && viewing(event.session) ? null : taken;
        if (isAnswered(event)) timing.cancel(event.session);
        const { pushed, verdict } = pushFor(event, was, judges, reply);
        const judged = { alerted: pushed !== null, muted: verdict.kind === 'mute' };
        if (fluxEvent.isKnown(event)) replies.observe(event, judged);
        if (pushed === null) return { alert: false, sent: Promise.resolve() };
        const scheduled = { ...pushed, session: event.session, seq: event.seq };
        return { alert: true, sent: timing.offer(scheduled).catch(failed) };
      } catch (error) {
        failed(error);
        return { alert: false, sent: Promise.resolve() };
      }
    },
    push: send,
    ephemeralFrame,
  };
};
