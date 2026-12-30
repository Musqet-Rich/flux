import type { AwakeClock } from '../away/awake-clock.ts';
import { finishRemovals } from '../session/finish-removals.ts';
import { settingOf } from '../session/setting-of.ts';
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

// What comes first of all, after a start and after a wake.
const beginning = (
  parts: CommandParts,
  runners: SessionRunners,
  awake: Pick<AwakeClock, 'asks'> | undefined,
): { begin: () => void; woke: () => void; isDone: () => boolean } => {
  let isBegun = false;
  let isUp = false;
  return {
    // Boxes do not connect to each other yet, so there is no wait before it (1-log, 3.2).
    begin: () => {
      if (isUp) return;
      if (!isBegun) {
        // What the last fluxd of this box left behind.
        const left = interruptedCommands(parts);
        if (left.length > 0) writeEntries(parts, left);
        // Before any session runs, as one whose folder is not in its place would get a new one. Never
        // after a wake, when a removal may be under way.
        finishRemovals(parts);
        isBegun = true;
      }
      const away = awake?.asks(settingOf(parts.log, { sort: 'away' }));
      isUp = true;
      runners.takeUp(away);
    },
    woke: () => {
      isUp = false;
    },
    isDone: () => isUp,
  };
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
  given: CommandParts,
  awake?: Pick<AwakeClock, 'asks'>,
): RunningSessions => {
  const parts = { ...given, live: later(given.live) };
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
      if (!isClosed) runners.retry();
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
