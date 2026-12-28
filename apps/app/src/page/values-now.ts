import type { SettingValues } from '@flux/protocol';
import { settings } from '@flux/protocol';

import type { Value } from '../connection/value-list.ts';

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

// As its owner calls it, once it has said so.
const boxName = (values: readonly Value[], box: string): string | undefined => {
  const info = values.find((one) => one.kind === 'box.info' && one.box === box);
  return info?.kind === 'box.info' ? (info.body.name ?? undefined) : undefined;
};

export const valuesNow: { setting: typeof setting; boxName: typeof boxName } = {
  setting,
  boxName,
};
