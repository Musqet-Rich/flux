import type { CommandArgs, CommandName, EntryBodies } from '@flux/protocol';

import type { SessionParts } from '../src/session/session-parts.ts';
import { APP, BOX } from './box-log.ts';
import type { Box } from './start-box.ts';

export interface BoxAsks {
  // Writes a command as the box that accepted it does, and calls for a look. Gives back its id.
  readonly command: <K extends CommandName>(
    name: K,
    args: CommandArgs[K],
    more?: Partial<EntryBodies['command']>,
  ) => string;
  // Opens a session with this first message, whose id comes back too.
  readonly open: (
    text: string,
    more?: Partial<CommandArgs['session.open']>,
  ) => { session: string; id: string };
  readonly send: (session: string, text: string, mode?: 'steer' | 'queue') => string;
  // Until one runs. Gives back its id.
  readonly running: (session: string) => Promise<string>;
  // Until no turn runs, this many having ended.
  readonly turns: (session: string, count: number) => Promise<void>;
}

// What a test sends to a running box.
export const boxAsks = (
  { store, sessions, until, bodies, result, state }: Box,
  { now, newId }: Pick<SessionParts, 'now' | 'newId'>,
): BoxAsks => {
  const command: BoxAsks['command'] = (name, args, more = {}) => {
    const id = more.id ?? newId();
    const body = { id, to: BOX, name, args, by: `app:${APP}`, until: now() + 60_000, ...more };
    store.append([{ kind: 'command', body }]);
    sessions.look();
    return id;
  };
  return {
    command,
    open: (text, more = {}) => {
      const message = { text };
      const id = command('session.open', { agent: 'claude', title: 'A title', message, ...more });
      const { session = '' } = (result(id)?.answer ?? {}) as { session?: string };
      return { session, id };
    },
    send: (session, text, mode = 'queue') =>
      command('session.send', { message: { text }, mode }, { to: session }),
    running: async (session) => {
      await until(() => state(session)?.doing === 'turn');
      return state(session)?.turn?.id ?? '';
    },
    turns: (session, count) =>
      until(
        () => state(session)?.doing === 'none' && bodies('turn.ended', session).length >= count,
      ),
  };
};
