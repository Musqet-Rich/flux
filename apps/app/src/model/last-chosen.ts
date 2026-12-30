import type { CommandArgs, SessionRow } from '@flux/protocol';

import { commandFacts } from '../chat/command-facts.ts';
import type { ListedCommand } from '../connection/commander.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

type Choice = CommandArgs['session.model'];

export interface Taken {
  choice: Choice;
  // As the session was then. Its next row says what it is.
  row: SessionRow | undefined;
}

// The choices of a model or effort that a box has taken, by session.
export type LastChosen = Watched<ReadonlyMap<string, Taken>>;

const { argsOf, isLost } = commandFacts;

const choices = (all: readonly ListedCommand[]): ListedCommand[] =>
  all.filter(({ name }) => name === 'session.model');

// The box says that a change is done just before it sends the session anew. `connection.commands` has
// dropped the change by then, so this has it for that moment.
export const lastChosen = ({
  commands,
  sessions,
}: Pick<Connection, 'commands' | 'sessions'>): LastChosen => {
  const taken = watched<ReadonlyMap<string, Taken>>(new Map());
  let before = choices(commands.now());
  commands.watch(() => {
    const now = choices(commands.now());
    const done = before.filter(
      ({ id, state }) => !isLost(state) && !now.some((one) => one.id === id),
    );
    before = now;
    if (done.length === 0) return;
    const rows = sessions.now().sessions;
    const all = new Map(taken.now());
    for (const one of done) {
      const row = rows.find(({ session }) => session === one.to);
      const earlier = all.get(one.to);
      const choice = argsOf(one, 'session.model') ?? {};
      all.set(one.to, { row, choice: { ...(earlier?.row === row && earlier?.choice), ...choice } });
    }
    taken.set(all);
  });
  return taken;
};
