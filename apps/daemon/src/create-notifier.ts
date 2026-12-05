import type { Ephemeral, FluxEvent, Wire } from '@flux/protocol';
import { base64url, fluxEvent } from '@flux/protocol';

import type { IdleNote } from './context-pushes.ts';
import type { PushStore } from './create-push-store.ts';
import type { PhoneRule, PhoneVerdict } from './routing/phone-verdict.ts';
import type { VapidKeys } from './web-push/vapid-token.ts';
import { sendPush } from './web-push/send-push.ts';

// Decides which events reach the operator's lock screen (architecture.md § Notifications): an
// ask, a done/blocked notify, and a session going idle after running. Sends to every
// subscription, forgets the dead ones, never throws into the event path. It is the single judge
// (ADR 0042 § 13): an event qualifies whether or not any subscription exists, and the caller
// stamps `alert` on its live frame from the same answer, so a device rings exactly when the box
// would push. With routing on, the router's phone rule (routing/phone-rule.ts) may overrule the
// flat rule for a session in a tree.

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

// Returns the message to push for this event, or null when it is not worth a notification.
const messageFor = (
  event: FluxEvent,
  wasRunning: (session: string) => boolean,
  enabled: (kind: NotifyKind) => boolean,
  idleNote: (session: string) => IdleNote | null,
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

// The push an event is worth: the phone rule's, or today's when the rule leaves it flat.
const pushFor = (event: FluxEvent, was: boolean, j: Judges): PushMessage | null => {
  const verdict: PhoneVerdict = fluxEvent.isKnown(event) ? j.rule(event) : { kind: 'flat' };
  return verdict.kind === 'flat'
    ? messageFor(event, () => was, j.enabled, j.idleNote)
    : ruledFor(event, verdict, was, j.enabled, j.idleNote);
};

// The notifier's failures go to the console: nothing in the event path may see them.
const failed = (error: unknown): void => {
  console.error(`flux daemon: notifier: ${String(error)}`);
};

// A context frame the tracker marked `ring: true` carries the stamp; no other ephemeral does.
const ephemeralFrame = (data: Ephemeral): Wire =>
  data.type === 'session.context' && data.ring === true
    ? { kind: 'ephemeral', data, alert: true }
    : { kind: 'ephemeral', data };

export const createNotifier = async (options: NotifierOptions): Promise<Notifier> => {
  const vapid: VapidKeys = await options.push.vapid();
  const enabled = options.enabled ?? ((): boolean => true);
  const idleNote = options.idleNote ?? ((): null => null);
  const rule = options.rule ?? ((): PhoneVerdict => ({ kind: 'flat' }));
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
  const running = new Set<string>();
  const track = (event: FluxEvent): boolean => {
    const was = running.has(event.session);
    if (fluxEvent.isKnown(event) && event.type === 'session.state') {
      if (event.payload.state === 'running') running.add(event.session);
      else running.delete(event.session);
    }
    return was;
  };
  return {
    vapidPublicKey: base64url.encode(vapid.publicKey),
    // A failure to judge or to send is logged, never thrown into the event path: the event is
    // still broadcast, unstamped when it could not be judged.
    notify: (event) => {
      try {
        const was = track(event);
        const message = pushFor(event, was, { rule, enabled, idleNote });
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
