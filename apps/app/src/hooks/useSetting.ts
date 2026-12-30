import type { AppParts } from '../page/app-parts.ts';
import type { SettingInSight } from '../page/setting-in-sight.ts';
import { settingInSight } from '../page/setting-in-sight.ts';
import type { SharedSort } from '../page/values-now.ts';
import { useWatched } from './useWatched.ts';

// A setting of the whole network, kept up to date, and whether a box can be reached.
export const useSetting = <K extends SharedSort>(
  { connection, changes }: Pick<AppParts, 'connection' | 'changes'>,
  sort: K,
  of?: string,
): SettingInSight<K> & { isUp: boolean } => ({
  ...settingInSight(useWatched(connection.values), useWatched(changes.standing), sort, of),
  isUp: useWatched(connection).state === 'ready',
});
