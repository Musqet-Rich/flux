import type { KnownEntry } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

// When an entry was written, by the clock of this box.
export const timeOf = (
  log: LogStore,
  { log: from, time }: Pick<KnownEntry, 'log' | 'time'>,
): number => log.toOurs(ids.boxOf(from), time);
