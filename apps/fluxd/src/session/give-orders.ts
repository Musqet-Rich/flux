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

// What came of an order.
export interface Came {
  readonly id: string;
  readonly result: CommandResult | undefined;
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

interface Given<K extends CommandName> extends Order<K> {
  readonly id: string;
}

// Has things done as this session: each is a command in the log, like one of an app, and is judged and
// done like that (6-director, 3.2). They are on the disk, all or none, before anything comes of one, so
// after a crash each is done once or was never given. One with an id that is there already is not given
// again. Resolves with what came of each, or with nothing for one that takes longer: it is done all the
// same.
export const giveOrders = <K extends CommandName>(
  { store, log, write, within = 5000 }: Giving,
  orders: readonly Given<K>[],
): Promise<Came[]> => {
  const by = `session:${log.session}`;
  const drafts = orders
    .filter(({ id }) => store.command(id) === undefined)
    .map(({ needs, ...order }): Draft => {
      const until = log.now() + commands.lifetime(order.name, 'session');
      return {
        kind: 'command',
        body: { ...order, needs: needs ?? null, by, term: log.term(), until },
      };
    });
  if (drafts.length > 0) write(drafts);
  return Promise.all(
    orders.map(async ({ id }) => ({ id, result: await resultOf(store, id, within) })),
  );
};
