import type { SettingValues } from '@flux/protocol';
import { settings } from '@flux/protocol';
import type { ReactElement, ReactNode } from 'react';
import { useId } from 'react';

import { useSetting } from '../hooks/useSetting.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { SharedSort } from '../page/values-now.ts';
import { SettingState } from './SettingState.tsx';

type Sort = Exclude<SharedSort, 'theme' | 'director'>;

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
  const about = useId();
  const { value, isKnown, change, isUp } = useSetting(parts, sort);
  const usual = settings.resolve(sort, undefined, 'full');
  const all = value === null || offered.includes(value) ? offered : [...offered, value];
  return (
    <div className="setting">
      <label className="set">
        <span>{label}</span>
        <select
          value={String(value)}
          disabled={!isKnown}
          aria-describedby={about}
          onChange={({ target }) => {
            const chosen = all.find((one) => String(one) === target.value);
            if (chosen !== undefined) parts.changes.change(sort, chosen);
          }}
        >
          {all.map((one) => (
            <option key={String(one)} value={String(one)}>
              {nameOf(one)}
              {one === usual ? ' (default)' : ''}
            </option>
          ))}
        </select>
      </label>
      <p id={about} className="small muted">
        {children}
      </p>
      <SettingState {...{ change, isKnown, isUp }} />
    </div>
  );
};
