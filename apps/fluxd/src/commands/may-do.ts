import type { RefusedCode } from '@flux/protocol';
import { commands, features, ids } from '@flux/protocol';

import type { CommandEntry, LogReads } from '../session/log-reads.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';

export interface CommandParts extends SessionParts {
  // Whether the box that accepted it is a member, and the app that sent it was not removed.
  readonly isFromMember: (command: CommandEntry) => boolean;
}

const isAsked = (parts: SessionParts, to: string): boolean =>
  ids.isSession(to) ? sessionLog(parts, to).isOurs() : to === parts.box;

// Whether a command is to be done now, in the order of 2-messages-versions, 3.2 step 4. `leave`: it
// gets no result, as it is another box's to answer, or has been answered. One that was cancelled
// has a result by then.
export const mayDo = (
  parts: CommandParts & { readonly reads: LogReads },
  command: CommandEntry,
): 'yes' | 'leave' | RefusedCode => {
  const { id, to, name, args, needs, until, by } = command.body;
  if (!parts.isFromMember(command) || !isAsked(parts, to) || parts.reads.hasResult(id)) {
    return 'leave';
  }
  if (!features.meets(needs, parts.features)) return 'unsupported';
  if (!commands.has(name) || !commands.understands(name, args)) return 'unsupported';
  if (parts.log.toOurs(ids.boxOf(command.log), until) < parts.now()) return 'expired';
  // What a manager may do is not built yet.
  if (by.startsWith('session:')) return 'unsupported';
  if (!ids.isSession(to)) return 'yes';
  const session = sessionLog(parts, to);
  return session.created() === undefined || session.isDeleted() ? 'not_possible' : 'yes';
};
