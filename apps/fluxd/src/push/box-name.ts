import { ids } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { settingOf } from '../session/setting-of.ts';
import { pushTitle } from './push-title.ts';

// As the operator calls it.
export const boxName = (log: LogStore, box: string): string => {
  const said = log.values('box.info').find((one) => ids.boxOf(one.log) === box)?.body.name;
  const name = settingOf(log, { sort: 'name', box }) ?? said ?? '';
  return name.trim() === '' ? 'your box' : pushTitle(name);
};
