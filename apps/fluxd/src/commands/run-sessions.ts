import { sessionLog } from '../session/session-log.ts';
import { SessionRunner } from '../session/session-runner.ts';
import { actOnCommands } from './act-on-commands.ts';
import type { CommandParts } from './may-do.ts';

export interface RunningSessions {
  // To be called when something new is in the log, such as a command or an answer, and also every
  // minute or so and after a wake: some sessions wait only for a time. Does what is due and returns;
  // what takes time goes on by itself.
  look: () => void;
  // Ends every agent, and resolves when they are gone.
  close: () => Promise<void>;
}

// Runs the sessions of this box, and does the commands that are for them.
export const runSessions = (given: CommandParts): RunningSessions => {
  const parts: CommandParts = {
    ...given,
    // Later, so that whoever hears of a step cannot call for the next one in the middle of it.
    live: (live) => {
      queueMicrotask(() => {
        given.live(live);
      });
    },
  };
  // Of the sessions that had something to do since fluxd started.
  const runners = new Map<string, SessionRunner>();
  let isClosed = false;

  const poke = (session: string): void => {
    const agent = parts.agents.get(sessionLog(parts, session).created()?.agent ?? '');
    if (agent === undefined) return;
    const runner = runners.get(session) ?? new SessionRunner(parts, agent, session);
    runners.set(session, runner);
    runner.next(true);
  };

  // What still waited when fluxd last ended.
  for (const { session } of parts.log.values('session.state')) {
    if (session !== undefined && parts.log.queue(session).length > 0) poke(session);
  }

  return {
    look: () => {
      if (isClosed) return;
      try {
        actOnCommands(parts, (session) => runners.get(session), poke);
      } catch (error) {
        // The one it stopped at was not done at all, and the next look tries it again.
        parts.trouble(error);
      }
      // Something else may have kept one waiting that is gone now, such as a full disk.
      for (const runner of runners.values()) runner.next();
    },
    close: async () => {
      isClosed = true;
      await Promise.all([...runners.values()].map((runner) => runner.close()));
    },
  };
};
