import type { SettingValues } from '@flux/protocol';
import { settings } from '@flux/protocol';

import type { Value, ValuesView } from '../connection/value-list.ts';
import { shownName } from '../line/shown-name.ts';

// A setting of the whole network as it is in force, or its default.
const setting = <K extends 'send' | 'settle-after' | 'director'>(
  values: readonly Value[],
  sort: K,
): SettingValues[K] | null => {
  const found = values.find(
    (one) => one.kind === 'setting' && settings.readName(one.body.name)?.sort === sort,
  );
  return settings.resolve(sort, found?.kind === 'setting' ? found.body.value : undefined, 'full');
};

// As a person calls it, or else its computer. The first is known of a box that is asleep as well.
const boxName = (values: readonly Value[], box: string): string | undefined => {
  const name = settings.writeName({ sort: 'name', box });
  const given = values.find((one) => one.kind === 'setting' && one.body.name === name);
  const chosen =
    given?.kind === 'setting' ? settings.resolve('name', given.body.value, 'full') : null;
  const info = values.find((one) => one.kind === 'box.info' && one.box === box);
  const own = info?.kind === 'box.info' ? info.body.name : undefined;
  return shownName(chosen ?? undefined) ?? shownName(own ?? undefined);
};

// The session that is the Director. `null`: there is none, which is known once a box has given all
// its values.
const director = ({ values, state }: ValuesView): string | null | undefined =>
  setting(values, 'director') ?? (state === 'ready' || state === 'catching_up' ? null : undefined);

export const valuesNow: {
  setting: typeof setting;
  director: typeof director;
  boxName: typeof boxName;
} = {
  setting,
  director,
  boxName,
};
