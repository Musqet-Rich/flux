import type { Command, CommandArgs } from '@flux/protocol';

import { quotedReply } from '../session/quoted-reply.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { freshCommand } from './fresh-command.ts';
import { messageEntries } from './message-entries.ts';
import type { Outcome } from './outcome.ts';
import type { SessionsHere } from './sessions-here.ts';
import { whyNotTaken } from './why-not-taken.ts';

// What a message to a session that is there already comes to.
export const sendCommand = (
  parts: SessionParts,
  command: Pick<Command, 'id' | 'to' | 'by'>,
  asked: CommandArgs['session.send'],
  { runners, looks }: SessionsHere,
): Outcome => {
  const { id, to, by } = command;
  const message = quotedReply.taken(parts.log, to, by, asked.message);
  const args = { ...asked, message };
  const { onlyToKnow, mode, fresh } = args;
  const refused = whyNotTaken(message);
  if (refused !== undefined) return { refused };
  if (onlyToKnow === true && (mode === 'steer' || fresh === true)) {
    return { refused: 'only_to_know' };
  }
  if (fresh === true)
    return freshCommand(parts, command, args, { runner: runners.made(to), looks });
  const { attachments, newId } = parts;
  const hasFiles = attachments.hasAll(message.attachments);
  const log = sessionLog(parts, to);
  return { entries: messageEntries(log, { id, by, newId, hasFiles }, args), session: to };
};
