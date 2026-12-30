import type { SettingValues } from '@flux/protocol';
import { settings } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { Value } from '../connection/value-list.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { InstructionsDraft } from './instructions-draft.ts';
import { instructionsDraft } from './instructions-draft.ts';
import type { SharedSort } from './values-now.ts';
import { valuesNow } from './values-now.ts';

// How the last change of a setting stands. `saved`: with this stamp, and it is in force until a
// later one is.
export type SettingChange =
  | { is: 'sent'; value: unknown }
  // `isOld`: the settings were closed since, so it is no news any more.
  | { is: 'saved'; value: unknown; stamp: number; isOld?: true }
  | { is: 'failed'; code: string };

export interface SettingChanges {
  // By the name of the setting. It outlives the window it was done in.
  standing: Watched<ReadonlyMap<string, SettingChange>>;
  // `null` is back to the default. Of two in a row the later one counts, also if the first has not
  // arrived yet. `of`: the agent, for its model or effort, or the box, for its
  // name.
  change: <K extends SharedSort>(sort: K, value: SettingValues[K] | null, of?: string) => void;
  // The settings are closed. What was refused is still told when they are opened again.
  closed: () => void;
  // The instructions for all agents that are being written and not saved.
  instructions: InstructionsDraft;
}

interface Which {
  sort: SharedSort;
  of: string | undefined;
}

const inForce = (values: readonly Value[], name: string): Value | undefined =>
  values.find((one) => one.kind === 'setting' && one.body.name === name);

const isRecord = (value: unknown): value is object => typeof value === 'object' && value !== null;

// What is written for this choice. A default is not written, but `null` (1-log, 2.3): or a later
// version could not change it. Of a setting with fields that goes for each of them.
const written = (sort: SharedSort, value: unknown): unknown => {
  const usual: unknown = settings.resolve(sort, undefined, 'full');
  if (!isRecord(value) || !isRecord(usual)) return value === usual ? null : value;
  const all = new Map(Object.entries(usual));
  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => [name, field === all.get(name) ? null : field]),
  );
};

// The changes that this app makes to the settings of the whole network.
export const settingChanges = ({
  set,
  values,
}: Pick<Connection, 'set' | 'values'>): SettingChanges => {
  const standing = watched<ReadonlyMap<string, SettingChange>>(new Map());
  const stands = (name: string, change: SettingChange): void => {
    standing.set(new Map([...standing.now(), [name, change]]));
  };

  // One at a time, as each has to name the stamp of the one before it.
  const save = async ({ sort, of }: Which, value: unknown, seen: number | null): Promise<void> => {
    const name = valuesNow.nameOf(sort, of);
    try {
      const body = { name, value: written(sort, value) };
      const { stamp } = await set({ kind: 'setting', body, stamp: seen });
      const now = standing.now().get(name);
      if (now?.is === 'sent' && now.value !== value) await save({ sort, of }, now.value, stamp);
      else stands(name, { is: 'saved', value, stamp });
    } catch (error) {
      stands(name, { is: 'failed', code: error instanceof AskError ? error.code : 'unknown' });
    }
  };

  return {
    standing,
    instructions: instructionsDraft(),
    closed: () => {
      standing.set(
        new Map(
          [...standing.now()].map(([name, one]) => [
            name,
            one.is === 'saved' ? { ...one, isOld: true } : one,
          ]),
        ),
      );
    },
    change: (sort, value, of) => {
      const name = valuesNow.nameOf(sort, of);
      const before = standing.now().get(name);
      const stamp = inForce(values.now().values, name)?.stamp ?? null;
      const mine = before?.is === 'saved' ? before.stamp : null;
      stands(name, { is: 'sent', value });
      if (before?.is === 'sent') return;
      void save({ sort, of }, value, mine === null ? stamp : Math.max(mine, stamp ?? mine));
    },
  };
};
