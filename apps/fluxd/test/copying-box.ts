import { entry } from '@flux/protocol';
import { onTestFinished } from 'vitest';

import type { BoxCopying, BoxCopyingOptions } from '../src/connection/box-copying.ts';
import { boxCopying } from '../src/connection/box-copying.ts';
import { type BoxesAwake, boxesAwake } from '../src/connection/boxes-awake.ts';
import type { MemberLine } from '../src/connection/member-line.ts';
import { DiskFullError } from '../src/log/disk-full-error.ts';
import type { LogStore } from '../src/log/log-store.ts';
import { type LogWorld, logs } from '../src/log/test/logs.ts';
import { type HandLine, handLine } from './hand-line.ts';

export interface CopyingBox {
  readonly id: string;
  readonly store: LogStore;
  readonly world: LogWorld;
  readonly others: BoxesAwake;
  readonly warnings: string[];
  readonly disk: Disk;
  // That one is no member any more.
  readonly removes: (name: string) => void;
  readonly passes: (ms: number) => void;
  readonly line: (to: string, type?: MemberLine['type']) => HandLine;
  readonly writes: (value: number) => void;
  readonly has: () => unknown;
  readonly close: BoxCopying['close'];
}

interface Disk {
  // Then nothing is stored, and what would store nothing works.
  isFull: boolean;
  // So many of the next looks at what there is and what is damaged go wrong.
  fails: number;
  // How often somebody looked at what is damaged.
  looks: number;
}

// Whether it would be stored.
const isNext = (store: LogStore, text: unknown): boolean => {
  const read = entry.read(text);
  return read.ok && read.value.seq === store.whole(read.value.log) + 1;
};

const mayFail = (disk: Disk): void => {
  if (disk.fails === 0) return;
  disk.fails -= 1;
  throw new Error('disk I/O error');
};

const onDisk = (store: LogStore, disk: Disk): LogStore => ({
  ...store,
  take: (texts, ...more) => {
    const isNews = texts.some((text) => isNext(store, text));
    if (disk.isFull && isNews) throw new DiskFullError(new Error('made up'));
    return store.take(texts, ...more);
  },
  giveUp: (place) => {
    if (disk.isFull) throw new DiskFullError(new Error('made up'));
    store.giveUp(place);
  },
  damaged: () => {
    disk.looks += 1;
    mayFail(disk);
    return store.damaged();
  },
  held: () => {
    mayFail(disk);
    return store.held();
  },
});

// The others, all of them full boxes.
const knownBoxes = (
  names: readonly string[],
): BoxCopyingOptions['members'] & Pick<CopyingBox, 'removes'> => {
  let all = names.map((one) => ({ id: logs.boxId(one), standing: 'served' }));
  const watching: (() => void)[] = [];
  return {
    all: () => all as never,
    isFull: () => true,
    watch: (changed) => {
      watching.push(changed);
    },
    removes: (name) => {
      all = all.filter(({ id }) => id !== logs.boxId(name));
      for (const changed of watching) changed();
    },
  };
};

// A box with a store of its own that copies with `known`, all of them full boxes.
export const copyingBox = (name: string, known: readonly string[]): CopyingBox => {
  const id = logs.boxId(name);
  const world = logs.world();
  let time = Date.UTC(2026, 0, 15, 12);
  const now = (): number => time;
  const real = world.open({ box: id, now });
  const disk = { isFull: false, fails: 0, looks: 0 };
  const store = onDisk(real, disk);
  const others = boxesAwake();
  const warnings: string[] = [];
  const { removes, ...members } = knownBoxes(known);
  const copying = boxCopying({
    self: id,
    store,
    others,
    members,
    now,
    warn: (sentence) => {
      warnings.push(sentence);
    },
  });
  onTestFinished(() => {
    copying.close();
    world.close();
  });
  return {
    id,
    store,
    world,
    others,
    warnings,
    disk,
    close: copying.close,
    line: (to, type = 'full') => handLine(copying, { id: logs.boxId(to), type }, now),
    removes,
    passes: (ms) => {
      time += ms;
    },
    writes: (value) => {
      store.append([{ kind: 'setting', body: { name: 'compact-at', value: 100_000 + value } }]);
    },
    has: () => store.values('setting')[0]?.body.value,
  };
};
