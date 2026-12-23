import { ClientError } from '../client/client-error.ts';
import type { AttachmentActions } from './attachment-actions.ts';
import { attachmentActions } from './attachment-actions.ts';
import { boxLink } from './box-link.ts';
import { droppedDrafts } from './dropped-drafts.ts';
import type { DraftOffer } from './held-writes.ts';
import { type ProcessActions, processActions } from './process-actions.ts';
import { type SharedActions, sharedActions } from './shared-actions.ts';
import { sessionLogs } from './session-logs.ts';
import type { StoreInternals } from './store-state.ts';

// Talking to a session, ending it and coming back (protocol.md § 7): send, clear the agent's
// context, restart it with a model and effort, archive, reopen, delete, rename. The lifecycle
// ones refresh the session list, since `archived`, `worktreeExists`, `model` and `effort` come
// from the box. Deleting resolves to an outcome because a
// `dirty` refusal is the view's to handle (it asks whether to discard), not the status bar's.

// What a restart asks for (ADR 0032): a string sets the field, null clears it to the box's
// default, absent keeps it; both absent is a plain restart.
export interface Spec {
  model?: string | null;
  effort?: string | null;
}

export interface DeleteOptions {
  removeWorktree: boolean;
  deleteBranch: boolean;
  discard: boolean;
}

// `dirty` carries the box's message (uncommitted files and the commits only on the box, listed)
// when the worktree holds work that exists nowhere else; null for any other failure, already
// reported.
export type DeleteOutcome = { ok: true } | { ok: false; dirty: string | null };

// The shared folder's reads ride here beside the attachments: files the other way, box to device.
// The process registry's list and stop (process-actions.ts) are the session panel's too.
export interface SessionActions extends AttachmentActions, SharedActions, ProcessActions {
  // Sends a message carrying every pending comment and every attachment the composer holds
  // ready; `replyTo` is the seq of the message it answers. What it took is cleared from the
  // composer draft once the box has the message.
  send: (session: string, text: string, replyTo?: number) => Promise<boolean>;
  // A quick reply (`flux_choices`, ADR 0063 § 3): the option's text alone. The composer's draft,
  // comments and files stay where they are, for the operator's own next message.
  sendChoice: (session: string, text: string) => Promise<boolean>;
  // A dropped write offered back as a draft (ADR 0042 § 20): `restoreDraft` puts it in the
  // composer, marked so its send clears the offer everywhere, and says whether it did (not while
  // the composer already holds a restored write); `dismissDraft` stops offering it on this
  // device, for good.
  restoreDraft: (session: string, offer: DraftOffer) => boolean;
  dismissDraft: (session: string, seq: number) => Promise<boolean>;
  draftDismissed: (session: string, seq: number) => boolean;
  clearSession: (session: string) => Promise<boolean>;
  // Closes the agent; the next send resumes it with the spec, which the summary then carries.
  restartSession: (session: string, spec: Spec) => Promise<boolean>;
  // The new title reaches the tab through `session.renamed`, so no refresh is needed.
  renameSession: (session: string, title: string) => Promise<boolean>;
  // The session meter (protocol.md § 7): nothing is logged for it, so the list is read again.
  setMeter: (session: string, on: boolean) => Promise<boolean>;
  // The Preview tab's URL (ADR 0044), null clearing it; it reaches every device's summary through
  // `session.preview`, as a rename does, so no refresh is needed.
  setPreview: (session: string, url: string | null) => Promise<boolean>;
  // Re-parents a session (ADR 0042 § 17), only behind `hierarchy`; a plain manager given a
  // parent becomes a Lead, and the sessions it could not adopt are kept in `leftUnassigned`.
  // The box sends `session.parent` for what moved; the list is read again all the same.
  setParent: (session: string, parent: string | null) => Promise<boolean>;
  // A tree row's "release" (ADR 0042 § 17): ends the session's operator hold and resets a tripped
  // breaker; with null, "resume all".
  release: (session: string | null) => Promise<boolean>;
  archiveSession: (session: string) => Promise<boolean>;
  unarchiveSession: (session: string) => Promise<boolean>;
  deleteSession: (session: string, options: DeleteOptions) => Promise<DeleteOutcome>;
}

const deliver = async (
  i: StoreInternals,
  files: ReturnType<typeof attachmentActions>,
  session: string,
  text: string,
  replyTo?: number,
): Promise<boolean> => {
  const draft = files.composer(session);
  const taken = files.ready(draft);
  const { draftOf } = draft;
  const { link } = i;
  // The message takes every comment pending on the box, so the log is brought up to date first:
  // one not opened, still on its first sync or behind after an outage would leave some out.
  let commentIds: string[] = [];
  const read = await boxLink.attempt(i, async () => {
    commentIds = await sessionLogs.pendingIds(i, session);
  });
  if (!read) return false;
  // Another daemon opened meanwhile (ADR 0037): the message is not for it.
  if (i.link !== link) return false;
  // Of the files there when it was sent, those not taken off since.
  const attachments = files.ready(draft).filter((id) => taken.includes(id));
  const params = {
    session,
    text,
    ...(commentIds.length > 0 ? { commentIds } : {}),
    ...(replyTo === undefined ? {} : { replyTo }),
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(draftOf === undefined ? {} : { draftOf }),
  };
  const ok = await boxLink.attempt(i, () => boxLink.call(i, 'agent.send', params));
  if (ok) files.clear(draft, { text, attachments, draftOf });
  return ok;
};

const send = async (
  i: StoreInternals,
  files: ReturnType<typeof attachmentActions>,
  ...message: [session: string, text: string, replyTo?: number]
): Promise<boolean> => {
  const draft = files.composer(message[0]);
  draft.sending = true;
  try {
    return await deliver(i, files, ...message);
  } finally {
    Reflect.deleteProperty(draft, 'sending');
  }
};

const archive = async (i: StoreInternals, session: string): Promise<void> => {
  await boxLink.call(i, 'sessions.archive', { session });
  await boxLink.refreshSessions(i);
};

const restart = async (i: StoreInternals, session: string, spec: Spec): Promise<void> => {
  await boxLink.call(i, 'sessions.restart', { session, ...spec });
  await boxLink.refreshSessions(i);
};

const setMeter = async (i: StoreInternals, session: string, on: boolean): Promise<void> => {
  await boxLink.call(i, 'sessions.setMeter', { session, on });
  await boxLink.refreshSessions(i);
};

const setParent = async (
  i: StoreInternals,
  session: string,
  parent: string | null,
): Promise<void> => {
  const change = await boxLink.call(i, 'sessions.setParent', { session, parent });
  // Whatever moved, or found a place, has no "not adopted" hint left to show.
  for (const moved of [session, ...change.adopted])
    Reflect.deleteProperty(i.state.leftUnassigned, moved);
  for (const left of change.unassigned) i.state.leftUnassigned[left] = session;
  await boxLink.refreshSessions(i);
};

const release = async (i: StoreInternals, session: string | null): Promise<void> => {
  await boxLink.call(i, 'sessions.release', session === null ? {} : { session });
  await boxLink.refreshSessions(i);
};

const unarchive = async (i: StoreInternals, session: string): Promise<void> => {
  await boxLink.call(i, 'sessions.unarchive', { session });
  await boxLink.refreshSessions(i);
};

const remove = async (
  i: StoreInternals,
  session: string,
  options: DeleteOptions,
): Promise<DeleteOutcome> => {
  const link = i.link;
  try {
    await boxLink.call(i, 'sessions.archive', { session, ...options });
  } catch (error) {
    if (error instanceof ClientError && error.code === 'dirty') {
      return { ok: false, dirty: error.message };
    }
    boxLink.reportFor(i, link, error);
    return { ok: false, dirty: null };
  }
  boxLink.clearActionError(i);
  await boxLink.refreshSessions(i);
  return { ok: true };
};

export const sessionActions = (i: StoreInternals): SessionActions => {
  const files = attachmentActions(i);
  return {
    ...files,
    ...sharedActions(i),
    ...processActions(i),
    send: (session, text, replyTo) => send(i, files, session, text, replyTo),
    sendChoice: (session, text) =>
      boxLink.attempt(i, () => boxLink.call(i, 'agent.send', { session, text })),
    restoreDraft: (session, offer) => droppedDrafts.restore(files.composer(session), offer),
    dismissDraft: (session, seq) =>
      boxLink.attempt(i, () => droppedDrafts.dismiss(i, session, seq)),
    draftDismissed: (session, seq) => droppedDrafts.dismissed(i, session, seq),
    clearSession: (session) =>
      boxLink.attempt(i, () => boxLink.call(i, 'sessions.clear', { session })),
    restartSession: (session, spec) => boxLink.attempt(i, () => restart(i, session, spec)),
    renameSession: (session, title) =>
      boxLink.attempt(i, () => boxLink.call(i, 'sessions.rename', { session, title })),
    setMeter: (session, on) => boxLink.attempt(i, () => setMeter(i, session, on)),
    setPreview: (session, url) =>
      boxLink.attempt(i, () => boxLink.call(i, 'sessions.setPreview', { session, url })),
    setParent: (session, parent) => boxLink.attempt(i, () => setParent(i, session, parent)),
    release: (session) => boxLink.attempt(i, () => release(i, session)),
    archiveSession: (session) => boxLink.attempt(i, () => archive(i, session)),
    unarchiveSession: (session) => boxLink.attempt(i, () => unarchive(i, session)),
    deleteSession: (session, options) => remove(i, session, options),
  };
};
