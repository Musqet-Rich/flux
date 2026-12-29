import { type AccountParts, accountAtStart } from './session/account-at-start.ts';
import type { AgentHere } from './session/session-parts.ts';

export interface AccountsAtStart extends AccountParts {
  // By name.
  agents: ReadonlyMap<string, AgentHere | undefined>;
  // Is told what went wrong. Must not throw.
  trouble: (error: unknown) => void;
}

// Looks once which account each agent of this box is signed in with, and writes what is news.
// Nothing waits for that. Gives what ends it, and resolves when no look runs any more.
export const accountsAtStart = ({
  agents,
  trouble,
  ...parts
}: AccountsAtStart): (() => Promise<void>) => {
  let isOver = false;
  const look = async (here: AgentHere): Promise<void> => {
    try {
      const entries = await accountAtStart(here, parts);
      if (!isOver && entries.length > 0) parts.log.append(entries);
    } catch (error) {
      trouble(error);
    }
  };
  const looks = [...agents.values()].flatMap((here) => (here ? [look(here)] : []));
  const all = Promise.all(looks);
  return async () => {
    isOver = true;
    await all;
  };
};
