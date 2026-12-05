import type { Ephemeral, FluxEvent, Wire } from '@flux/protocol';
import { base64url, fluxEvent } from '@flux/protocol';

import type { IdleNote } from './context-pushes.ts';
import type { PushStore } from './create-push-store.ts';
import type { ReplyPush } from './operator-reply.ts';
import { operatorReply } from './operator-reply.ts';
import type { PhoneRule, PhoneVerdict } from './routing/phone-verdict.ts';
import type { VapidKeys } from './web-push/vapid-token.ts';
import { sendPush } from './web-push/send-push.ts';

// Decides which events reach the operator's lock screen (architecture.md § Notifications): an
// ask, a done/blocked notify, and a session going idle after running. Sends to every
// subscription, forgets the dead ones, never throws into the event path. It is the single judge
// (ADR 0042 § 13): an event qualifies whether or not any subscription exists, and the caller
// stamps `alert` on its live frame from the same answer, so a device rings exactly when the box
// would push. With routing on, the router's phone rule (routing/phone-rule.ts) may overrule the
// flat rule for a session in a tree. A turn that answered the operator's own message and pushed no
// report of its own has its idle carry the reply instead (ADR 0049, operator-reply.ts).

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
  // The running turn's sources (turn-provenance.ts), read at its `turn.ended`: an `operator` turn's
  // reply is its status (ADR 0049). Absent, no turn counts as the operator's.
  sources?: (session: string) => readonly string[];
  fetch?: typeof fetch;
}

// `type` is an event type, or a push type of its own (`context-red`); an older service worker
// shows an unknown one under its default title.
export interface PushMessage {
  session: string;
  type: string;
  summary: string;
}

const text = new TextEncoder();

// An operator turn's reply at its idle (ADR 0049): under `notifyOnDone`, as the `done` it stands
// for, or a question under `notifyOnAsk` too, as an ask; null when neither is on, leaving the idle
// to today's rule. Its idle's note rides on it.
const replyMessage = (
  session: string,
  reply: ReplyPush,
  note: IdleNote | null,
  enabled: (kind: NotifyKind) => boolean,
): PushMessage | null => {
  const on = enabled('done') || (reply.question && enabled('ask'));
  if (!on) return null;
  const summary = note === null ? reply.summary : `${reply.summary} ${note.text}`;
  return { session, type: reply.question ? 'ask' : 'notify', summary };
};

// Returns the message to push for this event, or null when it is not worth a notification.
// `reply`: what an operator turn left for this idle (operator-reply.ts).
const messageFor = (
  event: FluxEvent,
  wasRunning: (session: string) => boolean,
  enabled: (kind: NotifyKind) => boolean,
  idleNote: (session: string) => IdleNote | null,
  reply: ReplyPush | null,
): PushMessage | null => {
  if (!fluxEvent.isKnown(event)) return null;
  const base = { session: event.session, type: event.type };
  if (event.type === 'ask' && enabled('ask')) return { ...base, summary: event.payload.question };
  if (event.type === 'notify' && event.payload.level !== 'info' && enabled('done')) {
    return { ...base, summary: event.payload.summary };
  }
  if (
    event.type === 'session.state' &&
    event.payload.state === 'idle' &&
    wasRunning(event.session)
  ) {
    // Taken whether or not the push is sent, so a note never rides a later turn's idle push.
    const note = idleNote(event.session);
    const told = reply === null ? null : replyMessage(event.session, reply, note, enabled);
    if (told !== null) return told;
    if (!enabled('idle') && note?.force !== true) return null;
    return { ...base, summary: note === null ? 'Agent finished' : `Agent finished. ${note.text}` };
  }
  return null;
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
): PushMessage | null => {
  const { session } = event;
  if (verdict.kind === 'push') {
    const { on, message } = verdict;
    // A push standing in for the idle's (a relay's end) takes the idle's note now, so the idle
    // after it never sends a forced one again.
    const note = message.type === 'session.state' ? idleNote(session) : null;
    const qualifies = on === 'always' || on.some((kind) => enabled(kind)) || note?.force === true;
    if (!qualifies) return null;
    return note === null
      ? { session, ...message }
      : { session, type: message.type, summary: `${message.summary}. ${note.text}` };
  }
  const idle = fluxEvent.isKnown(event) && event.type === 'session.state';
  if (!idle || event.payload.state !== 'idle' || !wasRunning) return null;
  const note = idleNote(session);
  if (note?.force !== true) return null;
  return { session, type: event.type, summary: `Agent finished. ${note.text}` };
};

interface Judges {
  rule: PhoneRule;
  enabled: (kind: NotifyKind) => boolean;
  idleNote: (session: string) => IdleNote | null;
}

// The push an event is worth: the phone rule's, or today's when the rule leaves it flat. An
// operator turn's reply rides only a flat idle: one the rule mutes (a routed child's, § 22) or
// pushes itself stays as the rule says.
const pushFor = (
  event: FluxEvent,
  was: boolean,
  j: Judges,
  reply: ReplyPush | null,
): PushMessage | null => {
  const verdict: PhoneVerdict = fluxEvent.isKnown(event) ? j.rule(event) : { kind: 'flat' };
  return verdict.kind === 'flat'
    ? messageFor(event, () => was, j.enabled, j.idleNote, reply)
    : ruledFor(event, verdict, was, j.enabled, j.idleNote);
};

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

export const createNotifier = async (options: NotifierOptions): Promise<Notifier> => {
  const vapid: VapidKeys = await options.push.vapid();
  const enabled = options.enabled ?? ((): boolean => true);
  const idleNote = options.idleNote ?? ((): null => null);
  const rule = options.rule ?? ((): PhoneVerdict => ({ kind: 'flat' }));
  const replies = operatorReply(options.sources ?? ((): string[] => []));
  const fetchOption = options.fetch === undefined ? {} : { fetch: options.fetch };
  const send = async (message: PushMessage): Promise<void> => {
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
  const track = runningTracker();
  return {
    vapidPublicKey: base64url.encode(vapid.publicKey),
    // A failure to judge or to send is logged, never thrown into the event path: the event is
    // still broadcast, unstamped when it could not be judged.
    notify: (event) => {
      try {
        const was = track(event);
        // Taken at every idle, so a reply never rides a later one.
        const reply = isIdle(event) ? replies.take(event.session) : null;
        const message = pushFor(event, was, { rule, enabled, idleNote }, reply);
        if (fluxEvent.isKnown(event)) replies.observe(event, message !== null);
        if (message === null) return { alert: false, sent: Promise.resolve() };
        return { alert: true, sent: send(message).catch(failed) };
      } catch (error) {
        failed(error);
        return { alert: false, sent: Promise.resolve() };
      }
    },
    push: send,
    ephemeralFrame,
  };
};
