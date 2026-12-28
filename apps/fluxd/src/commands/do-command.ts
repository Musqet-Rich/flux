import type { Command, Message } from '@flux/protocol';
import { commands, ids } from '@flux/protocol';

import type { CommandEntry } from '../session/log-reads.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { messageEntries } from './message-entries.ts';
import { openSession } from './open-session.ts';
import type { Outcome } from './outcome.ts';

// Files that come with a message, and the rest of a long one, are not kept by any box yet. An
// agent must never be given only a part of what was said (1-log, 2.2).
const isWhole = ({ attachments, whole }: Message): boolean =>
  (attachments ?? []).length === 0 && typeof whole !== 'string';

const cancel = (
  { reads }: SessionParts,
  command: string,
  to: string,
  open: readonly CommandEntry[],
): Outcome => {
  const named = open.find(({ body }) => body.id === command);
  if (named !== undefined && named.body.to !== to) return { refused: 'not_possible' };
  const inTime = !reads.hasResult(command);
  // This result is what stops it, also if the command itself is still to come from another box.
  const refused = { id: command, state: 'refused', code: 'cancelled' };
  return { entries: inTime ? [{ kind: 'command.result', body: refused }] : [], answer: { inTime } };
};

// What a command that may be done comes to. Everything it changes is entries, so there is no
// `started` (2-messages-versions, 3.2 step 5). `open`: all commands without a result.
export const doCommand = (
  parts: SessionParts,
  { id, to, name, args }: Command,
  open: readonly CommandEntry[],
): Outcome => {
  if (name === 'cancel' && commands.understands(name, args)) {
    return cancel(parts, args.command, to, open);
  }
  if (name === 'session.open' && commands.understands(name, args)) {
    if (!ids.isMember(to)) return { refused: 'not_possible' };
    return isWhole(args.message) ? openSession(parts, id, args) : { refused: 'unsupported' };
  }
  if (name === 'session.send' && commands.understands(name, args)) {
    if (!ids.isSession(to)) return { refused: 'not_possible' };
    if (!isWhole(args.message)) return { refused: 'unsupported' };
    return { entries: messageEntries(sessionLog(parts, to), id, args), session: to };
  }
  return { refused: 'unsupported' };
};
