import type { ReactElement } from 'react';

import { useMembers } from '../hooks/useMembers.ts';
import type { AppParts } from '../page/app-parts.ts';
import { memberRows } from '../page/member-rows.ts';

// In the list as well, as a lost device is out only once a box knows of it. The place is always
// there, or a screen reader would not hear what comes into it.
export const OpenRemovals = ({ parts }: { parts: AppParts }): ReactElement => {
  const { removed, values } = useMembers(parts);
  const names = removed
    .filter(({ isKnown }) => !isKnown)
    .map(({ member }) => memberRows.nameOf(values, member))
    .join(', ');
  return (
    <output>
      {names === '' ? null : (
        <div className="banner">
          <span className="grow">Removal not confirmed yet: {names}.</span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              parts.navigation.openSettings('devices');
            }}
          >
            More about it
          </button>
        </div>
      )}
    </output>
  );
};
