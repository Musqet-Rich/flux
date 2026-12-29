import { randomUUID } from 'node:crypto';

import type { Agent } from '../src/agent/agent.ts';
import type { CommandParts } from '../src/commands/may-do.ts';
import { runSessions } from '../src/commands/run-sessions.ts';
import type { Live } from '../src/session/live.ts';
import { bell } from './bell.ts';
import { type BoxAsks, boxAsks } from './box-asks.ts';
import { BOX, type BoxLog, boxLog } from './box-log.ts';

export interface Box extends BoxLog {
  readonly folder: string;
  readonly sessions: ReturnType<typeof runSessions>;
  readonly live: Live[];
  readonly troubles: unknown[];
  // Resolves once this holds. Looks again whenever something was written or shown.
  readonly until: (holds: () => boolean) => Promise<void>;
}

export type RunningBox = Box & BoxAsks;

export interface BoxOptions extends Partial<CommandParts> {
  // Between the store and all that writes to it.
  readonly around?: (store: Box['store']) => Box['store'];
}

// The scripted agent does not say which organisation its account is of, as a real one does.
const named = (agent: Agent): Agent => ({
  ...agent,
  signIn: async (place) => {
    const { account, ...found } = await agent.signIn(place);
    return { ...found, ...(account && { account: { organisation: 'org', ...account } }) };
  },
});

// A box with a real log in this folder, and this agent under the name `claude`. Whoever starts it
// also closes it and its store.
export const startBox = (agent: Agent, folder: string, options: BoxOptions = {}): RunningBox => {
  const { around = (one: Box['store']): Box['store'] => one, ...parts } = options;
  const { now = (): number => 1000, newId = randomUUID } = parts;
  const written = boxLog(folder, now);
  const { store } = written;
  const live: Live[] = [];
  const troubles: unknown[] = [];
  const { ring, until } = bell();
  const keepIn =
    <T>(list: T[]) =>
    (one: T): void => {
      list.push(one);
      ring();
    };
  const sessions = runSessions({
    box: BOX,
    log: around(store),
    agents: new Map([['claude', { agent: named(agent), ownModel: 'large' }]]),
    signIn: () => ({ env: {} }),
    reposFolder: folder,
    features: [],
    endLeftovers: () => Promise.resolve(),
    live: keepIn(live),
    trouble: keepIn(troubles),
    now,
    newId,
    isFromMember: () => true,
    ...parts,
  });
  const box = { folder, sessions, live, troubles, until, ...written };
  return { ...box, ...boxAsks(box, { now, newId }) };
};
