import type { SettingValues } from '@flux/protocol';
import { settings } from '@flux/protocol';

import type { ValuesView } from '../connection/value-list.ts';
import type { SettingChange } from './setting-changes.ts';
import type { SharedSort } from './values-now.ts';
import { valuesNow } from './values-now.ts';

export interface SettingInSight<K extends SharedSort> {
  value: SettingValues[K] | null;
  // Whether a box has said what is in force. Until then it is the default, and nothing to change.
  isKnown: boolean;
  // How the last change stands, if it still counts.
  change: SettingChange | undefined;
}

// A setting as the operator is shown it: as they have just chosen it, or else as it is in force.
export const settingInSight = <K extends SharedSort>(
  { state, values }: ValuesView,
  standing: ReadonlyMap<string, SettingChange>,
  sort: K,
  of?: string,
): SettingInSight<K> => {
  const name = valuesNow.nameOf(sort, of);
  const entry = values.find((one) => one.kind === 'setting' && one.body.name === name);
  const last = standing.get(name);
  // Someone has changed it since.
  const isOver = last?.is === 'saved' && (entry?.stamp ?? -1) > last.stamp;
  const change = isOver ? undefined : last;
  return {
    value:
      change === undefined || change.is === 'failed'
        ? valuesNow.setting(values, sort, of)
        : settings.resolve(sort, change.value, 'full'),
    // One that comes by before the first answer says nothing of the others.
    isKnown: state !== 'loading' && (state !== 'failed' || values.length > 0),
    change,
  };
};
