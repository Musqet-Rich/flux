import type { ReactElement } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import { ChooseSetting } from './ChooseSetting.tsx';

const daysText = (value: number | 'off' | 'forever'): string => {
  if (value === 'off') return 'Never';
  if (value === 'forever') return 'Forever';
  return value === 1 ? '1 day' : `${String(value)} days`;
};

// How all sessions go, unless something else is said for one. Only what a box goes by.
export const DefaultsPage = ({ parts }: { parts: AppParts }): ReactElement => (
  <>
    <ChooseSetting
      {...{ parts }}
      sort="settle-after"
      label="Settle quiet sessions after"
      offered={[1, 3, 7, 'off']}
      nameOf={daysText}
    >
      Applies at once, to every session. With Never, sessions stay in the list until you settle
      them.
    </ChooseSetting>
    <ChooseSetting
      {...{ parts }}
      sort="keep-details"
      label="Keep tool details"
      offered={[30, 90, 365, 'forever']}
      nameOf={daysText}
    >
      Counted from when a session settled. Older ones are deleted for good at the next daily
      clean-up. The chat itself stays.
    </ChooseSetting>
  </>
);
