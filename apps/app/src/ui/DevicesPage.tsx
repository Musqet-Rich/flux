import type { ReactElement } from 'react';

import type { MembersView } from '../hooks/useMembers.ts';
import type { AppParts } from '../page/app-parts.ts';
import { memberRows } from '../page/member-rows.ts';
import { AddDevice } from './AddDevice.tsx';
import { MembersPage } from './MembersPage.tsx';

interface ListProps {
  view: MembersView;
  remove: (member: string) => void;
}

const DeviceList = ({ view, remove }: ListProps): ReactElement => {
  const { members = [], membership, values, now } = view;
  const devices = memberRows.newestFirst(members).filter(({ type }) => type === 'app');
  return (
    <ul>
      {devices.map((one) => (
        <li key={one.id} className="set">
          <span className="grow">
            {memberRows.nameOf(values, one)}
            {one.id === membership?.self ? <b> · This device</b> : null}
            <span className="sub small muted">
              {memberRows.cameIn(one, { values, members, now })}. Id: {one.id}
            </span>
          </span>
          {one.id === membership?.self ? null : (
            <button
              type="button"
              className="btn"
              aria-label={`Remove ${memberRows.nameOf(values, one)}`}
              onClick={() => {
                remove(one.id);
              }}
            >
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );
};

// Every phone and browser that may use Flux.
export const DevicesPage = ({ parts }: { parts: AppParts }): ReactElement => (
  <MembersPage parts={parts}>
    {(view, remove) =>
      view.membership === undefined ? (
        <p>This device. This is a demo, so there are no others, and none can be added.</p>
      ) : (
        <>
          <DeviceList {...{ view, remove }} />
          <AddDevice {...{ parts, view }} />
        </>
      )
    }
  </MembersPage>
);
