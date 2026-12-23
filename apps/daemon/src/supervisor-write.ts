import type { Attachment, CodeRef } from '@flux/protocol';
import { attachment } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';
import { nudgeTexts } from './nudge-texts.ts';
import type { RefComment } from './render-refs.ts';
import type { Context } from './supervisor-context.ts';
import type { AttachedRecord, Reply, RideAlong, SendFrom } from './supervisor-types.ts';
import { turnProvenance } from './turn-provenance.ts';

// The pieces of a write the supervisor (create-session-supervisor.ts) prepares before logging it:
// a referenced file's content, the attachments as the log records them, the sender as a held
// write keeps it (ADR 0042 § 20), the wake text riding along with it (ADR 0042 § 7), and the
// refusal when the session closed meanwhile.

// A file at a revision, or null when it is binary or can't be read.
const fileContent = (ctx: Context, ref: CodeRef): Promise<string | null> =>
  ctx.git
    .show(ctx.worktree, ref.path, ref.rev)
    .then((file) => (file.binary ? null : file.content))
    .catch(() => null);

const logged = (files: AttachedRecord[]): Attachment[] =>
  files.map(({ id, name, mime, size }) => ({
    id,
    name,
    mime,
    size,
    image: attachment.isImage(mime, size),
  }));

const senderOf = (from: SendFrom) => {
  if (typeof from === 'object') return { kind: 'manager' as const, manager: from.manager };
  return { kind: from };
};

// Queued inbox entries ride along only with a write delivered as it arrives that starts a turn of
// its own (`starts`, with nothing else waiting for one), so that turn is theirs too; never with a
// slash command, which must stay a command. Asked just before the write is logged.
const rideOf = (
  ctx: Context,
  text: string,
  ride: (() => RideAlong | null) | undefined,
  starts: boolean,
): RideAlong | null => {
  if (ride === undefined || !starts || turnProvenance.hasUnconsumed(ctx)) return null;
  return nudgeTexts.isCommand(text) ? null : ride();
};

// A write as the supervisor's `send` takes it.
export interface Outgoing {
  text: string;
  // The review comments sent with it; the row logs their refs and ids, the prompt their words too.
  comments: RefComment[];
  commentIds: string[];
  reply: Reply | null;
  attachments: AttachedRecord[];
  from: SendFrom;
  draftOf?: number;
  ride?: () => RideAlong | null;
  // A manager's `/compact`, sent as a compaction step (ADR 0042 § 20): the manager that sent it.
  step?: { manager: string };
}

// The write's `msg.user` payload; `deferred` when a nudge sequence holds it (ADR 0042 § 20).
// `from` names the sender: a manager's `/compact` runs as a `{self}` turn (ADR 0042 § 20) but is
// the manager's.
const payloadOf = (out: Outgoing, deferred: boolean) => ({
  text: out.text,
  ...(out.comments.length === 0 ? {} : { refs: out.comments.map((c) => c.ref) }),
  ...(out.commentIds.length === 0 ? {} : { commentIds: out.commentIds }),
  ...(out.reply === null ? {} : { replyTo: out.reply.seq }),
  ...(out.attachments.length === 0 ? {} : { attachments: logged(out.attachments) }),
  ...(deferred ? { deferred: true } : {}),
  ...(out.draftOf === undefined ? {} : { draftOf: out.draftOf }),
  from: out.step === undefined ? turnProvenance.sourceOf(out.from) : `manager:${out.step.manager}`,
});

const closedMeanwhile = (): DaemonError =>
  new DaemonError('conflict', 'the session closed while the message was being prepared');

export const supervisorWrite: {
  closedMeanwhile: typeof closedMeanwhile;
  fileContent: typeof fileContent;
  payloadOf: typeof payloadOf;
  rideOf: typeof rideOf;
  senderOf: typeof senderOf;
} = { closedMeanwhile, fileContent, payloadOf, rideOf, senderOf };
