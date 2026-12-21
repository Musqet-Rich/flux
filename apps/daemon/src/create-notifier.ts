import type { FluxEvent } from '@flux/protocol';
import { base64url, fluxEvent } from '@flux/protocol';

import { crashPage } from './crash-page.ts';
import type { PushStore } from './create-push-store.ts';
import type { ReplyPush } from './operator-reply.ts';
import { operatorReply } from './operator-reply.ts';
import type { PhoneRule, PhoneVerdict } from './routing/phone-verdict.ts';
import type { VapidKeys } from './web-push/vapid-token.ts';
import { sendPush } from './web-push/send-push.ts';

// Decides which events reach the operator's lock screen (architecture.md § Notifications): a
// top-level session's flux_push, and a session going idle after running. Sends to every
// subscription, forgets the dead ones, never throws into the event path. It is the single judge
// (ADR 0042 § 13): an event qualifies whether or not any subscription exists, and the caller
// stamps `alert` on its live frame from the same answer, so a device rings exactly when the box
// would push. With routing on, the router's phone rule (routing/phone-rule.ts) may overrule the
// flat rule for a session in a tree. A turn that answered the operator's own message has its idle
// carry the reply instead (ADR 0049, operator-reply.ts), unless a device shows that session.
// Each push has a class (ADR 0060 § 1): "needs you" or progress. The notifier decides it and
// whether the toggles let it through; the push schedule (create-push-schedule.ts) decides when it
// goes out. Since ADR 0061 the agent chooses: the one "needs you" push an agent makes is a
// top-level session's `flux_push` (ADR 0063 § 3), under `notifyOnAsk`; a reply ending on a
// question is not pushed. A top-level session's crash outside a wake turn pages once, "needs you"
// too (crash-page.ts). `notifyOnDone` and `notifyOnIdle` gate progress. The box's own notices
// (`push`, box-push.ts) still push themselves. An `ask` or `notify` event, which only an older
// build logs, is never pushed.

// Whether the event qualified, and the push under way when it did.
export interface Judgement {
  alert: boolean;
  sent: Promise<void>;
}

export interface Notifier {
  // Judges at once, before the caller broadcasts the event; the push itself completes later.
  notify: (event: FluxEvent) => Judgement;
  // A push that is not an event's, sent as given; the caller has already applied its own rule for
  // whether to send. open-notifier.ts puts the box's own pushes through the schedule here.
  push: (message: PushMessage) => Promise<void>;
  // The session's process exited, before its `ended` is logged; `caused` by a close or an
  // operator interrupt (crash-page.ts).
  exited: (session: string, caused: boolean) => void;
  // base64url of the raw VAPID public key, handed to devices in `hello`.
  vapidPublicKey: string;
}

// Which of the three triggers the operator wants; consulted per event so a settings change
// applies at once.
export type NotifyKind = 'ask' | 'idle' | 'done';

// ADR 0060 § 1's classes: "needs you" waits in quiet hours or a mute; progress goes at once or
// not at all.
export type PushClass = 'needs' | 'progress';

// One push as the notifier judged it, keyed by the event that raised it.
export interface ScheduledPush {
  session: string;
  seq: number;
  cls: PushClass;
  message: PushMessage;
  // The agent chose it (flux_push, ADR 0061): it counts towards the session's 5-minute limit when
  // it rings late, and a live one (outside quiet hours and a mute) drops the session's held chosen
  // push, leaving a held box notice.
  chosen?: true;
}

// When a push goes out (create-push-schedule.ts); absent, every push goes at once.
export interface PushTiming {
  offer: (push: ScheduledPush) => Promise<void>;
}

export interface NotifierOptions {
  push: PushStore;
  subject: string;
  enabled?: (kind: NotifyKind) => boolean;
  // ADR 0042 § 13's rules for a routed box; flat for every event when absent.
  rule?: PhoneRule;
  // Whether the session's running turn answers the operator's own message, read at its
  // `turn.ended`: its reply is its status (ADR 0049). Absent, no turn does.
  answering?: (session: string) => boolean;
  // Whether a device shows the session now (`presence.set`): its reply needs no push.
  viewing?: (session: string) => boolean;
  timing?: PushTiming;
  // A crash now is a paced wake's, which delivery pages as a down manager (delivery-types.ts
  // `pagesDown`): no crash page of the notifier's too. Absent, none is.
  pagesDown?: (session: string) => boolean;
  fetch?: typeof fetch;
}

// `type` is an event type, or a push type of its own (`held`, `storm`); an older service worker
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
  chosen?: true;
}

const text = new TextEncoder();

// An operator turn's reply at its idle (ADR 0049): one that is not a question is progress under
// `notifyOnDone`, as the `done` it stands for. A question is "needs you", no longer pushed by
// itself (ADR 0061 § 2.1); null for it, or when the toggle is off, leaves the idle to today's
// rule.
const replyMessage = (
  session: string,
  reply: ReplyPush,
  enabled: (kind: NotifyKind) => boolean,
): Pushed | null => {
  if (reply.question || !enabled('done')) return null;
  return { message: { session, type: 'notify', summary: reply.summary }, cls: 'progress' };
};

// Returns the message to push for this event, or null when it is not worth a notification.
const messageFor = (
  event: FluxEvent,
  wasRunning: (session: string) => boolean,
  enabled: (kind: NotifyKind) => boolean,
): Pushed | null => {
  if (!fluxEvent.isKnown(event)) return null;
  const base = { session: event.session, type: event.type };
  if (
    event.type === 'session.state' &&
    event.payload.state === 'idle' &&
    wasRunning(event.session)
  ) {
    if (!enabled('idle')) return null;
    return { message: { ...base, summary: 'Agent finished' }, cls: 'progress' };
  }
  return null;
};

// A routed push: "everything has stopped" (`always`, director-phone.ts) is a notice of the box's
// own (ADR 0061 § 2.2), "needs you" under `notifyOnAsk`. One standing for an idle or a plain
// report is progress under `notifyOnIdle` or `notifyOnDone`: a plain `done` reaches the feed only
// by default. A mute pushes nothing.
const ruledFor = (
  session: string,
  verdict: Exclude<PhoneVerdict, { kind: 'flat' }>,
  enabled: (kind: NotifyKind) => boolean,
): Pushed | null => {
  if (verdict.kind !== 'push') return null;
  const message = { session, ...verdict.message };
  const { on } = verdict;
  if (on === 'always') return enabled('ask') ? { message, cls: 'needs' } : null;
  return on.some((kind) => enabled(kind)) ? { message, cls: 'progress' } : null;
};

// What came before the event: whether its session was running, and whether it is a crash.
interface Was {
  running: boolean;
  crashed: boolean;
}

interface Judges {
  rule: PhoneRule;
  enabled: (kind: NotifyKind) => boolean;
  pagesDown: (session: string) => boolean;
  viewing: (session: string) => boolean;
}

// A top-level session's `flux_push` (ADR 0063 § 3) is the "needs you" push the agent chose, under
// `notifyOnAsk`, unless the box logged it `notPushed` (operator-call.ts): no manager mutes it, as
// it has none.
const chosenOf = (event: FluxEvent, j: Judges): Pushed | null => {
  if (!fluxEvent.isKnown(event) || event.type !== 'push') return null;
  if (event.payload.notPushed === true || !j.enabled('ask')) return null;
  const message = { session: event.session, type: 'push', summary: event.payload.text };
  return { message, cls: 'needs', chosen: true };
};

// A crash the phone rule leaves flat, outside a paced wake turn: the one page (crash-page.ts).
const crashOf = (event: FluxEvent, verdict: PhoneVerdict, j: Judges): Pushed | null => {
  if (verdict.kind !== 'flat' || !j.enabled('ask')) return null;
  if (!fluxEvent.isKnown(event) || event.type !== 'session.state') return null;
  if (j.viewing(event.session)) return null;
  const summary = crashPage.summary(event.payload.reason);
  return { message: { session: event.session, type: event.type, summary }, cls: 'needs' };
};

// The push an event is worth, and the phone rule's verdict on it. An agent's flux_push goes
// first, whatever the verdict; then a crash's page. An operator turn's reply at its idle (`reply`, judged eligible at the turn's end) goes next, whatever the
// idle's own verdict: the `{self}` turns that may run before it mute their idle for the field
// Director. When its toggles keep it back, the idle is judged as without it: the phone rule's, or
// today's when the rule leaves it flat.
const pushFor = (event: FluxEvent, was: Was, j: Judges, reply: ReplyPush | null) => {
  const verdict: PhoneVerdict = fluxEvent.isKnown(event) ? j.rule(event) : { kind: 'flat' };
  const chosen = chosenOf(event, j);
  if (chosen !== null) return { pushed: chosen, verdict };
  // A paced wake's crash is delivery's to page, as a down manager: that page is the only one, so
  // the rule's own notice for the turn's end ("Everything has stopped") does not ring as well.
  if (was.crashed && j.pagesDown(event.session)) return { pushed: null, verdict };
  const crash = was.crashed ? crashOf(event, verdict, j) : null;
  if (crash !== null) return { pushed: crash, verdict };
  const told =
    reply === null || !was.running ? null : replyMessage(event.session, reply, j.enabled);
  if (told !== null) return { pushed: told, verdict };
  const pushed =
    verdict.kind === 'flat'
      ? messageFor(event, () => was.running, j.enabled)
      : ruledFor(event.session, verdict, j.enabled);
  return { pushed, verdict };
};

const isIdle = (event: FluxEvent): boolean =>
  fluxEvent.isKnown(event) && event.type === 'session.state' && event.payload.state === 'idle';

// The notifier's failures go to the console: nothing in the event path may see them.
const failed = (error: unknown): void => {
  console.error(`flux daemon: notifier: ${String(error)}`);
};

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
  const rule = options.rule ?? ((): PhoneVerdict => ({ kind: 'flat' }));
  const pagesDown = options.pagesDown ?? ((): boolean => false);
  const replies = operatorReply(options.answering ?? ((): boolean => false));
  const viewing = options.viewing ?? ((): boolean => false);
  const send = sender(options, vapid);
  const timing: PushTiming = options.timing ?? {
    offer: (pushed) => send(pushed.message),
  };
  const track = runningTracker();
  const crashes = crashPage.watch();
  return {
    vapidPublicKey: base64url.encode(vapid.publicKey),
    // A failure to judge or to send is logged, never thrown into the event path: the event is
    // still broadcast, unstamped when it could not be judged.
    notify: (event) => {
      try {
        const was = { running: track(event), crashed: crashes.crashed(event) };
        // Taken at every idle, so a reply never rides a later one; none for a session in view.
        const taken = isIdle(event) ? replies.take(event.session) : null;
        const reply = taken !== null && viewing(event.session) ? null : taken;
        const { pushed, verdict } = pushFor(
          event,
          was,
          { rule, enabled, pagesDown, viewing },
          reply,
        );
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
    exited: crashes.exited,
  };
};
