import type { CommandArgs } from '@flux/protocol';

import type { SessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { messageEntries } from './message-entries.ts';
import type { Outcome } from './outcome.ts';
import { whyNotTaken } from './why-not-taken.ts';

// What a message to a session that is there already comes to. `id`: of the command.
export const sendCommand = (
  { attachments, newId }: Pick<SessionParts, 'attachments' | 'newId'>,
  log: SessionLog,
  id: string,
  args: CommandArgs['session.send'],
): Outcome => {
  const refused = whyNotTaken(args.message);
  if (refused !== undefined) return { refused };
  const hasFiles = attachments.hasAll(args.message.attachments);
  return { entries: messageEntries(log, { id, newId, hasFiles }, args), session: log.session };
};
