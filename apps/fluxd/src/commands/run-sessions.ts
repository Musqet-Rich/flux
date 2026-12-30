import { writeEntries } from '../session/write-entries.ts';
import { EraseSessions } from './erase-sessions.ts';
import { actOnCommands } from './act-on-commands.ts';
import { interruptedCommands } from './interrupted-commands.ts';
import type { CommandParts } from './may-do.ts';
import { SessionRunners } from './session-runners.ts';
import { tidyWorktrees } from './tidy-worktrees.ts';

export interface RunningSessions {
  // To be called when something new is in the log, such as a command or an answer, and also every
  // minute or so and after a wake: some sessions wait only for a time. Does what is due and returns;
  // what takes time goes on by itself.
  look: () => void;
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

// Runs the sessions of this box, and does the commands that are for them.
export const runSessions = (given: CommandParts): RunningSessions => {
  const parts = { ...given, live: later(given.live) };
  const runners = new SessionRunners(parts);
  const tidy = tidyWorktrees(parts, runners);
  const erasing = new EraseSessions(parts, runners);
  let isClosed = false;
  let isBegun = false;

  // First of all, what the last fluxd of this box left behind.
  const begin = (): void => {
    if (isBegun) return;
    const left = interruptedCommands(parts);
    if (left.length > 0) writeEntries(parts, left);
    isBegun = true;
    runners.takeUp();
  };
  // What it stops at was not done at all, and the next look tries it again.
  const tryIt = (step: () => void): void => {
    try {
      step();
    } catch (error) {
      parts.trouble(error);
    }
  };
  tryIt(begin);

  return {
    look: () => {
      if (isClosed) return;
      tryIt(() => {
        begin();
        actOnCommands(parts, runners);
      });
      runners.next();
      tidy();
      tryIt(() => {
        erasing.look();
      });
    },
    renewHistories: () => runners.renewHistories(),
    close: async () => {
      isClosed = true;
      await Promise.all([erasing.close(), runners.close()]);
    },
  };
};
