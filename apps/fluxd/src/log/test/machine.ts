import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import type { Copier } from '../copier.ts';
import type { Draft, LogStore } from '../log-store.ts';
import type { LogWorld } from './logs.ts';
import { logs } from './logs.ts';
import type { MemberRules } from './member-rules.ts';
import type { Net } from './net.ts';

// One box of the model: its file, which can be put back to an older one, and its clock.
export interface Machine {
  // Another one after it was removed and has joined again.
  id: string;
  // `new`: has worked alone so far. `out`: was removed.
  stage: 'new' | 'member' | 'out';
  rules: MemberRules;
  store: LogStore;
  copier: Copier;
  clock: () => number;
  // Where its file is.
  folder: () => string;
  // Stores, and tells the others as fluxd would.
  write: (...drafts: Draft[]) => void;
  // Writes what box it is, first in every new log.
  introduce: () => void;
  // Stops as a kill does, and starts again with what the disk had then or at the last `backUp`.
  restart: (from: 'now' | 'backup') => void;
  backUp: () => void;
  // The same file under another version of fluxd, which works everything out again.
  reopen: (version: string) => void;
  close: () => void;
}

interface Place {
  lines: Net;
  // Everything that was ever written, by its place.
  written: Map<string, string>;
  time: () => number;
  // The ids of all but this one that are in the network now.
  others: (box: string) => () => string[];
  // A new name each time.
  next: (name: string) => string;
}

const file = 'log.db';

// The files as they are at this moment, the side file too.
const copyOf = (world: LogWorld): LogWorld => {
  const copy = logs.world();
  for (const end of ['', '-wal']) {
    const from = join(world.folder, file + end);
    if (existsSync(from)) copyFileSync(from, join(copy.folder, file + end));
  }
  return copy;
};

const record = (
  written: Map<string, string>,
  { store, copier }: Machine,
  drafts: readonly Draft[],
): void => {
  const entries = store.append(drafts);
  for (const { log, seq, text } of entries) written.set(`${log} ${seq}`, text);
  copier.wrote(entries);
};

export const machine = (
  { lines, written, time, others, next }: Place,
  id: string,
  ahead: number,
  rules: MemberRules,
): Machine => {
  let world = logs.world();
  let backup = copyOf(world);
  const options = { now: () => time() + ahead, isFull: () => true, logName: () => next('run') };
  const open = (box: string, version = '3.0.0'): Pick<Machine, 'store' | 'copier'> => {
    const store = world.open({ box, version, ...options });
    return { store, copier: lines.add(box, store, () => true, others(box)) };
  };
  const self: Machine = {
    id,
    stage: 'new',
    rules,
    ...open(id),
    clock: options.now,
    folder: () => world.folder,
    write: (...drafts) => {
      record(written, self, drafts);
    },
    introduce: () => {
      self.write({ kind: 'box.info', body: { version: '3.0.0', features: [] } });
    },
    restart: (from) => {
      lines.remove(self.id);
      const old = world;
      world = copyOf(from === 'now' ? world : backup);
      old.close();
      Object.assign(self, open(self.id));
      self.introduce();
    },
    backUp: () => {
      backup.close();
      backup = copyOf(world);
    },
    reopen: (version) => {
      lines.remove(self.id);
      Object.assign(self, open(self.id, version));
    },
    close: () => {
      world.close();
      backup.close();
    },
  };
  self.introduce();
  return self;
};
