import { ids } from '@flux/protocol';

import type { LogStore } from './log/log-store.ts';
import { type OfferedAgents, offeredAgents } from './offered-agents.ts';
import { type SaidOfBox, writeBoxInfo } from './write-box-info.ts';

export interface BoxInfoOptions {
  // This box.
  self: string;
  store: LogStore;
  // What its computer is called.
  name?: string | undefined;
  version: string;
  // As Node names it.
  platform?: NodeJS.Platform;
  features: readonly string[];
  relays: () => readonly string[];
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

// As the app is to call them. Flux runs on no other.
const systems: Partial<Record<NodeJS.Platform, string>> = { darwin: 'mac', linux: 'linux' };

export interface BoxInfo {
  // The same store. Whoever writes to this one never gets in before the `box.info`, which has to be
  // the first entry of each log (1-log, 3.4), also if the disk was full when fluxd started.
  store: LogStore;
  // Says from now on what these offer too. Gives them back, and they are to be used.
  tellOf: (agents: OfferedAgents['agents']) => OfferedAgents['agents'];
  close: () => void;
}

const notWritten = 'what this box is could not be written to its log. It is tried again.';

// Writes a `box.info` if it is another than the last one, and says once if that does not work.
const writer = (
  { store, warn }: Pick<BoxInfoOptions, 'store' | 'warn'>,
  infoNow: () => SaidOfBox,
): { say: () => void; trySay: () => void } => {
  let said = '';
  let isTrouble = false;
  const say = (): void => {
    const info = infoNow();
    const text = JSON.stringify(info);
    if (text === said) return;
    writeBoxInfo({ store, warn }, info);
    said = text;
  };
  return {
    say,
    trySay: () => {
      try {
        say();
        isTrouble = false;
      } catch {
        if (!isTrouble) warn(notWritten);
        isTrouble = true;
      }
    },
  };
};

// Writes what this box is: at every start, and again when its relays change or what its agents
// offer.
export const sayBoxInfo = (options: BoxInfoOptions): BoxInfo => {
  const { self, store, name, version, platform, features, relays } = options;
  const system = platform && systems[platform];
  const last = store.values('box.info').find(({ log }) => ids.boxOf(log) === self)?.body.agents;
  // Until its agents are looked for, it says of them what it said last.
  let offered: Pick<OfferedAgents, 'list'> = { list: () => last ?? undefined };
  const { say, trySay } = writer(options, () => {
    const agents = offered.list();
    return {
      ...(name !== undefined && { name }),
      version,
      features: [...features],
      ...(system !== undefined && { system }),
      relays: [...relays()],
      ...(agents && { agents }),
    };
  });
  let isOver = false;
  // Later, as whoever calls is in the middle of a step. If it does not work, the next entry of this
  // box brings it along.
  const again = (): void => {
    queueMicrotask(() => {
      if (!isOver) trySay();
    });
  };
  trySay();
  store.watch(({ kinds }) => {
    if (kinds.has('setting')) again();
  });
  return {
    store: {
      ...store,
      append: (drafts) => {
        say();
        return store.append(drafts);
      },
    },
    tellOf: (agents) => {
      const listened = offeredAgents({ agents, known: last ?? [], changed: again });
      offered = listened;
      again();
      return listened.agents;
    },
    close: () => {
      isOver = true;
    },
  };
};
