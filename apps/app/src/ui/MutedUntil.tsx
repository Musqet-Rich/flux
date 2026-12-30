import type { ReactElement, ReactNode } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import { snoozeTimes } from '../list/snooze-times.ts';
import { whenText } from '../list/when-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { SelectRow } from './SelectRow.tsx';

interface Props {
  clock: AppParts['clock'];
  until: number | null | undefined;
  isOff: boolean;
  pick: (until: number | null) => void;
  children: ReactNode;
}

// No notification at all for a while.
export const MutedUntil = ({ clock, until, isOff, pick, children }: Props): ReactElement => {
  const now = useWatched(clock);
  const muted = typeof until === 'number' && until > now ? until : null;
  const offered = snoozeTimes(now).map((one) => ({
    value: one.until,
    name: one.label.replace('Snooze', 'Mute'),
  }));
  return (
    <SelectRow<number | null>
      label="Mute everything"
      value={muted}
      options={[
        { value: null, name: 'Not muted' },
        ...(muted === null ? [] : [{ value: muted, name: `Muted, ends ${whenText(muted, now)}` }]),
        ...offered.filter(({ value }) => value !== muted),
      ]}
      {...{ isOff, pick }}
      about="On every device. What still needs you is told when it is over."
    >
      {children}
    </SelectRow>
  );
};
