import type { CommandArgs, CommandName, CommandResult } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { Draft, LogStore } from '../log/log-store.ts';
import type { SessionLog } from './session-log.ts';

export interface Order<K extends CommandName> {
  // Of a session or a box.
  readonly to: string;
  readonly name: K;
  readonly args: CommandArgs[K];
  readonly needs?: readonly string[] | undefined;
}

interface Giving {
  readonly store: LogStore;
  // Of the manager.
  readonly log: SessionLog;
  readonly write: (drafts: readonly Draft[]) => void;
  // How long to wait for what comes of it, in milliseconds.
  readonly within?: number;
}

const ended = (store: LogStore, id: string): CommandResult | undefined =>
  store
    .results(id)
    .map(({ body }) => body)
    .find(({ state }) => state !== 'started');

const resultOf = async (
  store: LogStore,
  id: string,
  within: number,
): Promise<CommandResult | undefined> => {
  const { promise, resolve } = Promise.withResolvers<{ result?: CommandResult }>();
  // A second answer changes nothing.
  const look = (): void => {
    const result = ended(store, id);
    if (result) resolve({ result });
  };
  const unwatch = store.watch(look);
  // The log is not read then: each write was looked at, and by then fluxd may have closed it.
  const clock = setTimeout(() => {
    resolve({});
  }, within);
  // fluxd need not go on for it.
  clock.unref();
  look();
  const { result } = await promise;
  unwatch();
  clearTimeout(clock);
  return result;
};

// Has something done as this session: the command goes into the log, like one of an app, and is judged
// and done like that (6-director, 3.2). It is on the disk before anything comes of it, so after a crash
// it is done once or was never given. With an id that is there already it is not given again. Resolves
// with what came of it, or with nothing if that takes longer: it is done all the same.
export const giveOrder = async <K extends CommandName>(
  { store, log, write, within = 5000 }: Giving,
  id: string,
  { to, name, args, needs }: Order<K>,
): Promise<CommandResult | undefined> => {
  if (store.command(id) === undefined) {
    const by = `session:${log.session}`;
    const until = log.now() + commands.lifetime(name, 'session');
    const body = { id, to, name, args, needs: needs ?? null, by, term: log.term(), until };
    write([{ kind: 'command', body }]);
  }
  return resultOf(store, id, within);
};
