import type { RefusedCode } from '@flux/protocol';
import { commands, features, ids } from '@flux/protocol';

import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { mayManage } from '../team/may-manage.ts';
import type { Updating } from './box-update-command.ts';
import type { CommandEntry } from './command-entry.ts';

export interface CommandParts extends SessionParts {
  // Nothing if this fluxd cannot be updated.
  readonly updates?: Updating | undefined;
  // Whether the box that accepted it is a member, and the app that sent it was not removed.
  readonly isFromMember: (command: CommandEntry) => boolean;
  // Deletes what an agent of this box has kept under this id, whether or not that agent is still
  // installed. `mayGo` is asked right before. Rejects if some of it is still there.
  readonly eraseHistory: (id: string, mayGo: () => boolean) => Promise<void>;
  // Deletes what this box keeps of a session beside its log. `mayGo` is asked before each step, and
  // ends it. Rejects if some of it is still there though it may go.
  readonly forget: (session: string, mayGo: () => boolean) => Promise<void>;
}

const isAsked = (parts: SessionParts, to: string): boolean =>
  ids.isSession(to) ? sessionLog(parts, to).isOurs() : to === parts.box;

// Whether a command is to be done now, in the order of 2-messages-versions, 3.2 step 4. `leave`: it
// gets no result, as it is another box's to answer, or has been answered. One that was cancelled
// has a result by then.
export const mayDo = (
  parts: CommandParts,
  command: CommandEntry,
): 'yes' | 'leave' | RefusedCode => {
  const { id, to, name, args, needs, until, by } = command.body;
  if (!parts.isFromMember(command) || !isAsked(parts, to) || parts.log.results(id).length > 0) {
    return 'leave';
  }
  if (!features.meets(needs, parts.features)) return 'unsupported';
  if (!commands.has(name) || !commands.understands(name, args)) return 'unsupported';
  if (parts.log.toOurs(ids.boxOf(command.log), until) < parts.now()) return 'expired';
  if (ids.isSession(to)) {
    const session = sessionLog(parts, to);
    if (session.created() === undefined || session.isDeleted()) return 'not_possible';
  }
  return by.startsWith('session:') ? mayManage(parts.log, command) : 'yes';
};
