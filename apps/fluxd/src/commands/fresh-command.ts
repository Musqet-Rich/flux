import type { Command, CommandArgs, RefusedCode } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import { agentHistory } from '../session/agent-history.ts';
import { clearEntries } from '../session/clear-entries.ts';
import { lookBeforeFresh } from '../session/look-before-fresh.ts';
import { type SessionLog, sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import type { SessionRunner } from '../session/session-runner.ts';
import type { FreshLooks } from './fresh-looks.ts';
import { messageEntries } from './message-entries.ts';
import type { Outcome } from './outcome.ts';

interface Here {
  readonly runner: Pick<SessionRunner, 'isResting'> | undefined;
  readonly looks: FreshLooks;
}

// What stands in the way by the log alone.
const whyNot = (log: SessionLog, runner: Here['runner']): RefusedCode | undefined => {
  const { doing = 'none', background } = log.state() ?? {};
  // This box has no agent for it.
  if (!runner) return 'not_possible';
  if (doing !== 'none' || (background ?? []).length > 0 || !runner.isResting()) return 'in_turn';
  // It would run before this one, in an agent that knows nothing any more.
  return log.queue().some((one) => !fluxItem.isOfItsWork(one)) ? 'messages_wait' : undefined;
};

// An order to an agent that is to begin anew with it (6-director, 3.2). The context is cleared and the
// message joins the queue in one go, so whatever happens there is never one without the other. What has to
// be looked at outside the log comes first, and after that all is judged once more in the same step.
export const freshCommand = (
  parts: SessionParts,
  { id, to, by }: Pick<Command, 'id' | 'to' | 'by'>,
  args: CommandArgs['session.send'],
  { runner, looks }: Here,
): Outcome => {
  const log = sessionLog(parts, to);
  const refused = whyNot(log, runner);
  if (refused !== undefined) return { refused };
  const last = agentHistory.lastTurn(log.state());
  if (!last) {
    // It has read nothing since it began, so it needs no clearing.
    const { newId, attachments } = parts;
    const hasFiles = attachments.hasAll(args.message.attachments);
    const entries = messageEntries(log, { id, by, newId, hasFiles }, args);
    return { entries, session: to, answer: { cleared: false } };
  }
  if (!lookBeforeFresh.hasNothing(log)) {
    const found = looks.of(id, to);
    if (!found) return { isLooking: true };
    if (found.why !== undefined) return { refused: found.why };
  }
  const { message, sentTo } = args;
  const isPerson = !by.startsWith('session:');
  return {
    entries: [
      ...clearEntries(parts, log, { id: parts.newId(), after: last.id }),
      // Nothing else waits, and all that Flux had for its work has gone with that work.
      log.entry('queue', {
        id,
        from: isPerson ? 'operator' : by,
        // So nothing that the same one sends right behind it is read before it.
        mode: 'steer',
        status: 'waiting',
        turn: null,
        reports: null,
        ...(!isPerson && { sentTo }),
        message,
      }),
    ],
    session: to,
    answer: { cleared: true },
  };
};
