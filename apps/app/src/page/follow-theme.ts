import type { Connection } from '../connection/connection.ts';
import type { DeviceLook } from './device-look.ts';
import type { SettingChanges } from './setting-changes.ts';
import { settingInSight } from './setting-in-sight.ts';

// Light or dark is a setting of all devices. Until a box has said it, this one looks as it did when
// it last knew.
export const followTheme = (
  { values }: Pick<Connection, 'values'>,
  { standing }: Pick<SettingChanges, 'standing'>,
  { setMode }: Pick<DeviceLook, 'setMode'>,
): void => {
  const look = (): void => {
    const { value, isKnown } = settingInSight(values.now(), standing.now(), 'theme');
    if (isKnown) setMode(value?.mode ?? 'system');
  };
  look();
  values.watch(look);
  standing.watch(look);
};
