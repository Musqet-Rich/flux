import type { CommandArgs } from '@flux/protocol';

import { agentHistory } from '../session/agent-history.ts';
import type { SessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { turnEntries } from '../session/turn-entries.ts';
import type { Outcome } from './outcome.ts';

// "Go on?", "Try again" and "Look again": what is held may go, and who pays is looked at anew.
// With nothing in the queue that could go the agent is told to carry on, unless it has nothing to
// carry on with: it has not begun, and its first message is all that it is to get, or its context was
// cleared.
const goOn = (log: SessionLog, { attachments, newId }: SessionParts): Outcome => {
  const { session } = log;
  const queue = log.queue();
  const freed = turnEntries.letGo(log);
  const state = log.state();
  const isIdle = state?.doing === 'none';
  if (
    queue.some(({ message }) => attachments.hasAll(message?.attachments)) ||
    (queue.length > 0 && !isIdle) ||
    (isIdle && !agentHistory.lastTurn(state))
  ) {
    return { entries: freed, session, isFreed: true };
  }
  // It is at it already.
  if (!isIdle) return { refused: 'not_possible' };
  return {
    entries: [
      ...freed,
      turnEntries.carryOn(log, newId(), { why: 'The operator wants you to go on.', isGone: false }),
    ],
    session,
  };
};

// What a box does not have is kept all the same: it may have it later, and until then the session
// says what it runs on. The session hears of it as of every entry.
const choose = (log: SessionLog, { model, effort }: CommandArgs['session.model']): Outcome => ({
  entries: [
    ...turnEntries.tryFull(log),
    log.change({ ...(model !== undefined && { model }), ...(effort !== undefined && { effort }) }),
  ],
});

// What the person says of the turns to come: that they may, and on what they run.
export const nextCommands = { goOn, choose };
