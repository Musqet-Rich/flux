import type { DraftOffer } from './held-writes.ts';
import type { ComposerDraft, PendingAttachment, StoreInternals } from './store-state.ts';

// The drafts offered back for the operator's dropped writes (held-writes.ts, ADR 0042 § 20), on
// this device's side: putting one back in the composer, and dismissing one. Every device shows
// an offer until some device resends it. A dismissal takes it off this device only, so it is
// kept here, in the device's own storage under `storageKey`, like the folded strips
// (folded-strips.ts), and survives a reload. A restore is not a dismissal: the composer draft is
// memory only, so the offer is merely hidden while the draft holds it (`draftOf`), and comes back
// if a reload, or emptying the box, loses the draft. Keyed by daemon, session and seq, since two
// daemons may each have a session of the same id; the list keeps the newest `limit`.

const storageKey = 'dismissedDrafts';
const limit = 200;

const isList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const key = (daemon: string | null, session: string, seq: number): string =>
  `${daemon ?? ''} ${session} ${String(seq)}`;

// Reads the device's list; run when the connection is adopted (device-choices.ts).
const load = async (i: StoreInternals): Promise<void> => {
  const stored = await i.options.storage.get(storageKey).catch(() => null);
  if (isList(stored)) i.state.dismissedDrafts = stored.slice(-limit);
};

const dismissed = (i: StoreInternals, session: string, seq: number): boolean =>
  i.state.dismissedDrafts.includes(key(i.state.activeDaemon, session, seq));

const dismiss = async (i: StoreInternals, session: string, seq: number): Promise<void> => {
  const entry = key(i.state.activeDaemon, session, seq);
  if (i.state.dismissedDrafts.includes(entry)) return;
  // Built and stored as a plain array: the state's is a reactive proxy, which storage cannot
  // clone.
  const next = [...i.state.dismissedDrafts, entry].slice(-limit);
  i.state.dismissedDrafts = next;
  await i.options.storage.set(storageKey, next);
};

// The dropped message's files, already on the box and the session's own, go back as ready
// chips. `kept`, so taking one off the composer leaves the file alone: the dropped message's row
// still shows it.
const chips = (offer: DraftOffer): PendingAttachment[] =>
  offer.attachments.map((a, index) => ({
    key: `draft-${String(offer.seq)}-${String(index)}-${a.id}`,
    id: a.id,
    name: a.name,
    mime: a.mime,
    size: a.size,
    image: a.image,
    preview: null,
    status: 'ready',
    progress: 1,
    error: null,
    kept: true,
  }));

// Puts the dropped write back in the composer, ahead of anything already typed there, and marks
// the draft as its resend (`draftOf`), so the send clears the offer on every device. One at a
// time: a draft already holding another restored write is left alone (the composer says so).
const restore = (draft: ComposerDraft, offer: DraftOffer): boolean => {
  if (draft.draftOf !== undefined) return false;
  const typed = draft.text.trim();
  draft.text = typed === '' ? offer.text : `${offer.text}\n\n${typed}`;
  const present = new Set(draft.attachments.map((a) => a.id));
  draft.attachments.push(...chips(offer).filter((a) => !present.has(a.id)));
  draft.draftOf = offer.seq;
  return true;
};

export const droppedDrafts: {
  storageKey: string;
  limit: number;
  load: typeof load;
  dismissed: typeof dismissed;
  dismiss: typeof dismiss;
  restore: typeof restore;
} = { storageKey, limit, load, dismissed, dismiss, restore };
