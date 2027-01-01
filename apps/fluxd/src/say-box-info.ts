import type { OfferedAgent } from '@flux/protocol';
import { ids } from '@flux/protocol';
import { isDeepStrictEqual } from 'node:util';

import { boxWorries } from './box-worries.ts';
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
  // The data folder, whose disk is watched.
  folder: string;
  now: () => number;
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

// As the log gives it back: a field that is `undefined`, as the version of an agent can be, is not there.
const asRead = (info: SaidOfBox): unknown => JSON.parse(JSON.stringify(info));

// Writes a `box.info` if it is another than the last one, and says once if that does not work. `last`: what was
// said before this start. The log of this start begins with one also if that is the same, but not before there
// is something else to write: a fluxd that ends at once, again and again, would leave a log each time.
const writer = (
  { store, warn }: Pick<BoxInfoOptions, 'store' | 'warn'>,
  infoNow: () => SaidOfBox,
  last: unknown,
): { say: () => void; trySay: () => void; isUnwritten: () => boolean } => {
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
        if (said !== '' || !isDeepStrictEqual(asRead(infoNow()), last)) say();
        isTrouble = false;
      } catch {
        if (!isTrouble) warn(notWritten);
        isTrouble = true;
      }
    },
    isUnwritten: () => isTrouble,
  };
};

type Always = Pick<BoxInfoOptions, 'name' | 'version' | 'platform' | 'features' | 'relays'>;

const infoOf = ({ name, version, platform, features, relays }: Always): SaidOfBox => {
  const system = platform && systems[platform];
  return {
    ...(name !== undefined && { name }),
    version,
    features: [...features],
    ...(system !== undefined && { system }),
    relays: [...relays()],
  };
};

// Writes what this box is: at a start if it is another than before, and again when its relays change, what its
// agents offer, or what the operator should know of it.
export const sayBoxInfo = (options: BoxInfoOptions): BoxInfo => {
  const { self, store, folder, now, warn } = options;
  const before = store.values('box.info').find(({ log }) => ids.boxOf(log) === self)?.body;
  const last = before?.agents;
  // Until its agents are looked for, it says of them what it said last.
  let offered: () => OfferedAgent[] | undefined = () => last ?? undefined;
  let isOver = false;
  // Later, as whoever calls is in the middle of a step. If it does not work, the next entry of this
  // box brings it along, or the next look at its worries.
  const again = (): void => {
    queueMicrotask(() => {
      if (!isOver) trySay();
    });
  };
  const infoNow = (): SaidOfBox => {
    const agents = offered();
    return { ...infoOf(options), ...(agents && { agents }), ...worries.now() };
  };
  const { say, trySay, isUnwritten } = writer(options, infoNow, before);
  const worries = boxWorries({ folder, now, last: before, changed: again, isUnwritten, warn });
  worries.look();
  trySay();
  store.watch(({ kinds }) => {
    if (kinds.has('setting')) again();
  });
  return {
    store: {
      ...store,
      append: (drafts) => {
        say();
        const written = store.append(drafts);
        worries.saw(drafts);
        return written;
      },
    },
    tellOf: (agents) => {
      const listened = offeredAgents({ agents, known: last ?? [], changed: again });
      offered = listened.list;
      again();
      return listened.agents;
    },
    close: () => {
      isOver = true;
      worries.close();
    },
  };
};
