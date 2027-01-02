import type { AwakeClock } from '../away/awake-clock.ts';
import { accountUse } from '../session/account-use.ts';
import { EraseSessions } from './erase-sessions.ts';
import { actOnCommands } from './act-on-commands.ts';
import { beginning } from './beginning.ts';
import type { CommandParts } from './may-do.ts';
import { SessionRunners } from './session-runners.ts';
import { tidyWorktrees } from './tidy-worktrees.ts';

export interface RunningSessions {
  // To be called when something new is in the log, such as a command or an answer, and also every
  // minute or so and after a wake: some sessions wait only for a time. Does what is due and returns;
  // what takes time goes on by itself.
  look: () => void;
  // Something new waits for this session, which may have had nothing to do since the start.
  poke: (session: string) => void;
  // Tries again what waited only for a time. To be called every few seconds, so that the tries of
  // several sessions do not all go at once.
  retry: () => void;
  // The computer slept. To be called before the next look, which then does as after a start.
  woke: () => void;
  // Whether that look has yet to come.
  isWaking: () => boolean;
  // Whether all that comes of a start or a wake is written.
  isTakenUp: () => boolean;
  // Keeps the agents' own histories from being cleaned up. To be called at the start and every few
  // hours. Never rejects.
  renewHistories: () => Promise<void>;
  // Ends every agent, and resolves when they are gone.
  close: () => Promise<void>;
}

// Later, so that whoever hears of a step cannot call for the next one in the middle of it.
const later =
  (tell: CommandParts['live']): CommandParts['live'] =>
  (live) => {
    queueMicrotask(() => {
      tell(live);
    });
  };

// What it stops at was not done at all, and the next look tries it again.
const trying =
  ({ trouble }: Pick<CommandParts, 'trouble'>) =>
  (step: () => void): void => {
    try {
      step();
    } catch (error) {
      trouble(error);
    }
  };

// Runs the sessions of this box, and does the commands that are for them. `awake`: says whether the
// person is asked before they go on, after a start or a wake.
export const runSessions = (
  given: Omit<CommandParts, 'accountUse'>,
  awake?: Pick<AwakeClock, 'asks'>,
): RunningSessions => {
  const live = later(given.live);
  const use = accountUse({ ...given, live });
  const parts = { ...given, live, accountUse: use };
  const runners = new SessionRunners(parts);
  const tidy = tidyWorktrees(parts, runners);
  const erasing = new EraseSessions(parts, runners);
  let isClosed = false;
  const start = beginning(parts, runners, awake);
  const tryIt = trying(parts);
  tryIt(start.begin);

  const look = (): void => {
    if (isClosed) return;
    tryIt(() => {
      start.begin();
      act();
    });
    runners.next();
    tidy();
    tryIt(() => {
      erasing.look();
    });
  };
  const act = actOnCommands(parts, runners, look);

  return {
    look,
    poke: (session) => {
      if (!isClosed) runners.poke(session);
    },
    retry: () => {
      if (isClosed) return;
      runners.retry();
      tryIt(use.writeDue);
    },
    woke: start.woke,
    isWaking: () => !isClosed && !start.isDone(),
    isTakenUp: () => start.isDone() && runners.isTakenUp(),
    renewHistories: () => runners.renewHistories(),
    close: async () => {
      isClosed = true;
      await Promise.all([erasing.close(), runners.close()]);
    },
  };
};
