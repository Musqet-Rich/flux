import type { SettingValues } from '@flux/protocol';

export interface Absence {
  readonly setting: SettingValues['away'] | null;
  // When the box was last known to be awake. Nothing if nobody can say.
  readonly last: number | undefined;
  readonly now: number;
  // An update left its mark before it ended fluxd.
  readonly isUpdate: boolean;
}

const minute = 60_000;
const long = 24 * 60 * minute;
// An older mark is from an update that never got as far as a start.
const freshMark = 10 * minute;
// A clock is put right by some seconds now and then.
const putRight = 10 * minute;

// Whether the person is asked before this box goes on by itself (4-session-life, 3.2, "After a long
// time away"). If it cannot be said how long the box was away, it was long.
export const mustAsk = ({ setting, last, now, isUpdate }: Absence): boolean => {
  if (setting === 'carry-on') return false;
  // The clock was put back, by more than one that is put right.
  if (last === undefined || last > now + putRight) return true;
  const away = now - last;
  return setting === 'ask' ? !(isUpdate && away < freshMark) : away > long;
};
