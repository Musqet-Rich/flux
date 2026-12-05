import type { Attachment, CodeRef } from '@flux/protocol';
import { attachment } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';
import { nudgeTexts } from './nudge-texts.ts';
import type { Context } from './supervisor-context.ts';
import type { AttachedRecord, SendFrom } from './supervisor-types.ts';

// The pieces of a write the supervisor (create-session-supervisor.ts) prepares before logging it:
// a referenced file's content, the attachments as the log records them, the sender as a held
// write keeps it (ADR 0042 § 20), the wake text riding along with it (ADR 0042 § 7), and the
// refusal when the session closed meanwhile.

// A file at a revision, or null when it is binary or can't be read.
const fileContent = (ctx: Context, ref: CodeRef): Promise<string | null> =>
  ctx.git.show(ctx.worktree, ref.path, ref.rev).then(
    (file) => (file.binary ? null : file.content),
    () => null,
  );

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
  ride: (() => string | null) | undefined,
  starts: boolean,
): string | null => {
  if (ride === undefined || !starts || ctx.provenance.unconsumed.length > 0) return null;
  return nudgeTexts.isCommand(text) ? null : ride();
};

const closedMeanwhile = (): DaemonError =>
  new DaemonError('conflict', 'the session closed while the message was being prepared');

export const supervisorWrite: {
  closedMeanwhile: typeof closedMeanwhile;
  fileContent: typeof fileContent;
  logged: typeof logged;
  rideOf: typeof rideOf;
  senderOf: typeof senderOf;
} = { closedMeanwhile, fileContent, logged, rideOf, senderOf };
