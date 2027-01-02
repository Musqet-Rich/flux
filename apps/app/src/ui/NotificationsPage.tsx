import type { Notifications } from '@flux/protocol';
import type { ReactElement } from 'react';

import { useSetting } from '../hooks/useSetting.ts';
import type { AppParts } from '../page/app-parts.ts';
import { CheckRow } from './CheckRow.tsx';
import { DeviceNotices } from './DeviceNotices.tsx';
import { MutedUntil } from './MutedUntil.tsx';
import { QuietHours } from './QuietHours.tsx';
import { SettingState } from './SettingState.tsx';

const sorts = [
  {
    sort: 'needs-you',
    label: 'An agent needs me',
    about: 'It asks you something, or its work cannot go on without you.',
  },
  {
    sort: 'work-stops',
    label: 'Work stops on a box',
    about:
      'Its account is used up or signed out, or its payment was refused. Also once a day in the 7 days before its sign-in ends.',
  },
  {
    sort: 'done',
    label: 'An agent finishes',
    about: 'Its work is over, and nothing of it waits or still runs.',
  },
  {
    sort: 'idle',
    label: 'A turn ends',
    about: 'Also if something that the agent started still runs, or a message waits.',
  },
] as const;

// Whether this device is told, and what every device is told of.
export const NotificationsPage = ({ parts }: { parts: AppParts }): ReactElement => {
  const { value, isKnown, change, isUp } = useSetting(parts, 'notifications');
  const pick = (next: Notifications): void => {
    parts.changes.change('notifications', { ...value, ...next });
  };
  return (
    <>
      <DeviceNotices {...{ parts }} />
      <fieldset className="group">
        <legend>For every device that has them on</legend>
        {sorts.map(({ sort, label, about }) => (
          <CheckRow
            key={sort}
            {...{ label, about }}
            isOn={value?.[sort] === true}
            isOff={!isKnown}
            pick={(isOn) => {
              pick({ [sort]: isOn });
            }}
          />
        ))}
        <QuietHours
          quiet={value?.quiet}
          isOff={!isKnown}
          pick={(quiet) => {
            pick({ quiet });
          }}
        />
        <MutedUntil
          clock={parts.clock}
          until={value?.['muted-until']}
          isOff={!isKnown}
          pick={(until) => {
            pick({ 'muted-until': until });
          }}
        >
          <SettingState {...{ change, isKnown, isUp }} />
        </MutedUntil>
      </fieldset>
    </>
  );
};
