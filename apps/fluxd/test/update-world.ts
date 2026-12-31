import type { BoxUpdate } from '@flux/protocol';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

import { lastAwake } from '../src/away/last-awake.ts';
import { BoxUpdates, type BoxUpdatesParts } from '../src/update/box-updates.ts';
import { BOX, type BoxLog, boxLog } from './box-log.ts';
import { type HandUpdate, handUpdate } from './hand-update.ts';
import { tempFolder } from './temp-folder.ts';

export interface UpdateWorld {
  readonly hand: HandUpdate;
  readonly log: BoxLog;
  // The sessions that something runs in.
  atWork: string[];
  readonly faults: unknown[];
  readonly updates: BoxUpdates;
  readonly another: (more?: Partial<BoxUpdatesParts>) => BoxUpdates;
  // What the mark holds, if it is there.
  readonly mark: () => string | undefined;
  // When the box was last awake, as far as it is noted.
  readonly noted: () => number | undefined;
  readonly said: () => BoxUpdate | undefined;
  // The state of each value so far.
  readonly allSaid: () => string[];
}

export const aSession = `${BOX}-one`;

export const markIn = (folder: string): string | undefined => {
  const path = join(folder, 'updating');
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
};

export const withoutNulls = (value: BoxUpdate | undefined): object | undefined =>
  value && Object.fromEntries(Object.entries(value).filter(([, one]) => one !== null));

const now = (): number => 1000;

// The updates of a box whose sessions only the test knows. It is always the same moment.
export const updateWorld = async (isService = true): Promise<UpdateWorld> => {
  const folder = await tempFolder();
  const log = boxLog(folder, now);
  const all: BoxUpdates[] = [];
  onTestFinished(() => {
    // Or one that waits for ever because of a fault would go on after its test.
    for (const one of all) void one.close();
    log.store.close();
  });
  const hand = handUpdate(isService);
  const faults: unknown[] = [];
  const another: UpdateWorld['another'] = (more = {}) => {
    const updates = new BoxUpdates({
      ...hand.here,
      box: BOX,
      store: log.store,
      mark: lastAwake(folder),
      runs: () => world.atWork,
      now,
      fault: (error) => {
        faults.push(error);
      },
      ...more,
    });
    all.push(updates);
    return updates;
  };
  const world: UpdateWorld = {
    hand,
    log,
    atWork: [],
    faults,
    updates: another(),
    another,
    mark: () => markIn(folder),
    noted: () => lastAwake(folder).read(),
    said: () => log.bodies('box.update').at(-1),
    allSaid: () => log.bodies('box.update').map(({ state }) => state),
  };
  return world;
};
