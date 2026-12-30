import type { SettingValues } from '@flux/protocol';
import { settings } from '@flux/protocol';
import type { ReactElement, ReactNode } from 'react';

import { useSetting } from '../hooks/useSetting.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { SharedSort } from '../page/values-now.ts';
import { SelectRow } from './SelectRow.tsx';
import { SettingState } from './SettingState.tsx';

type Sort = Exclude<
  SharedSort,
  | 'theme'
  | 'notifications'
  | 'remove-merged-worktrees'
  | 'director'
  | 'model'
  | 'effort'
  | 'instructions'
  | 'name'
>;

interface Props<K extends Sort> {
  parts: Pick<AppParts, 'connection' | 'changes'>;
  sort: K;
  label: string;
  // What is offered. If something else is in force, that is there as well.
  offered: readonly SettingValues[K][];
  nameOf: (value: SettingValues[K]) => string;
  // What it does, and when a change applies.
  children: ReactNode;
}

// A setting with a few values to choose from. It is saved at once.
export const ChooseSetting = <K extends Sort>(props: Props<K>): ReactElement => {
  const { parts, sort, label, offered, nameOf, children } = props;
  const { value, isKnown, change, isUp } = useSetting(parts, sort);
  const usual = settings.resolve(sort, undefined, 'full');
  const all = value === null || offered.includes(value) ? offered : [...offered, value];
  return (
    <SelectRow
      {...{ label, value }}
      options={all.map((one) => ({
        value: one,
        name: one === usual ? `${nameOf(one)} (default)` : nameOf(one),
      }))}
      isOff={!isKnown}
      pick={(chosen) => {
        parts.changes.change(sort, chosen);
      }}
      about={children}
    >
      <SettingState {...{ change, isKnown, isUp }} />
    </SelectRow>
  );
};
