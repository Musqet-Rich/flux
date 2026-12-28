import type { SettingName, SettingSort } from '@flux/protocol';
import { settings } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

// A setting as this box goes by it, or `null` if there is none.
export const settingOf = <K extends SettingSort>(
  log: LogStore,
  name: SettingName & { sort: K },
): ReturnType<typeof settings.resolve<K>> => {
  const wanted = settings.writeName(name);
  const found = log.values('setting').find(({ body }) => body.name === wanted);
  return settings.resolve(name.sort, found?.body.value, 'full');
};
