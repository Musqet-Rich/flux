import type { Command, CommandArgs } from '@flux/protocol';

import type { SessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { messageEntries } from './message-entries.ts';
import type { Outcome } from './outcome.ts';
import { whyNotTaken } from './why-not-taken.ts';

// What a message to a session that is there already comes to. `id` and `by`: of the command.
export const sendCommand = (
  { attachments, newId }: Pick<SessionParts, 'attachments' | 'newId'>,
  log: SessionLog,
  { id, by }: Pick<Command, 'id' | 'by'>,
  args: CommandArgs['session.send'],
): Outcome => {
  const refused = whyNotTaken(args.message);
  if (refused !== undefined) return { refused };
  if (args.onlyToKnow === true && args.mode === 'steer') return { refused: 'only_to_know' };
  const hasFiles = attachments.hasAll(args.message.attachments);
  return { entries: messageEntries(log, { id, by, newId, hasFiles }, args), session: log.session };
};
