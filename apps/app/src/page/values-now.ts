import type { SettingValues } from '@flux/protocol';
import { settings } from '@flux/protocol';

import type { Value, ValuesView } from '../connection/value-list.ts';
import { shownName } from '../line/shown-name.ts';
import { boxInfo } from '../model/box-info.ts';

// Those that go for the whole network.
export type SharedSort =
  | 'send'
  | 'away'
  | 'settle-after'
  | 'keep-details'
  | 'compact-at'
  | 'remove-merged-worktrees'
  | 'theme'
  | 'notifications'
  | 'director'
  | 'team-limit'
  | 'model'
  | 'effort'
  | 'instructions'
  | 'name';

// By its sort, and for `model` and `effort` the agent, or for `name` the box.
const nameOf = (sort: SharedSort, of?: string): string => {
  if (of === undefined) return settings.writeName({ sort });
  return settings.writeName(sort === 'name' ? { sort, box: of } : { sort, of });
};

// A setting of the whole network as it is in force, or its default.
const setting = <K extends SharedSort>(
  values: readonly Value[],
  sort: K,
  of?: string,
): SettingValues[K] | null => {
  const name = nameOf(sort, of);
  const found = values.find((one) => one.kind === 'setting' && one.body.name === name);
  return settings.resolve(sort, found?.kind === 'setting' ? found.body.value : undefined, 'full');
};

// Of the entry that is in force, if there is one.
const stamp = (values: readonly Value[], sort: SharedSort, of?: string): number | null => {
  const name = nameOf(sort, of);
  return values.find((one) => one.kind === 'setting' && one.body.name === name)?.stamp ?? null;
};

// As a person calls it, or else its computer. The first is known of a box that is asleep as well.
const ownName = (values: readonly Value[], box: string): string | undefined => {
  const name = nameOf('name', box);
  const given = values.find((one) => one.kind === 'setting' && one.body.name === name);
  const chosen =
    given?.kind === 'setting' ? settings.resolve('name', given.body.value, 'full') : null;
  const info = values.find((one) => one.kind === 'box.info' && one.box === box);
  const own = info?.kind === 'box.info' ? info.body.name : undefined;
  return shownName(chosen ?? undefined) ?? shownName(own ?? undefined);
};

// Computers are often called the same, so then the first characters of its id tell which box it is.
const boxName = (values: readonly Value[], box: string): string | undefined => {
  const name = ownName(values, box);
  const isShared =
    name !== undefined &&
    values.some(
      (one) => one.kind === 'box.info' && one.box !== box && ownName(values, one.box) === name,
    );
  return isShared ? `${name} (${box.slice(0, 6)})` : name;
};

// The session that is the Director. `null`: there is none, which is known once a box has given all
// its values.
const director = ({ values, state }: ValuesView): string | null | undefined =>
  setting(values, 'director') ?? (state === 'ready' || state === 'catching_up' ? null : undefined);

// Whether this box, asleep or not, has said that it can do this.
const hasFeature = (values: readonly Value[], box: string, feature: string): boolean =>
  boxInfo(values, box)?.features?.includes(feature) === true;

export const valuesNow: {
  setting: typeof setting;
  stamp: typeof stamp;
  nameOf: typeof nameOf;
  director: typeof director;
  boxName: typeof boxName;
  hasFeature: typeof hasFeature;
} = {
  setting,
  stamp,
  nameOf,
  director,
  boxName,
  hasFeature,
};
