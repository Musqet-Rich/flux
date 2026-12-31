import type { ReactElement } from 'react';

import { useSetting } from '../hooks/useSetting.ts';
import type { AppParts } from '../page/app-parts.ts';
import { CheckRow } from './CheckRow.tsx';
import { SettingState } from './SettingState.tsx';

const sort = 'remove-merged-worktrees';

// Whether settling removes folders. It deletes files that git does not have, so that is said here.
export const MergedWorktrees = ({
  parts,
}: {
  parts: Pick<AppParts, 'connection' | 'changes'>;
}): ReactElement => {
  const { value, isKnown, change, isUp } = useSetting(parts, sort);
  return (
    <CheckRow
      label="Remove merged worktrees"
      isOn={value === true}
      isOff={!isKnown}
      pick={(isOn) => {
        parts.changes.change(sort, isOn);
      }}
      about={
        <>
          <p>
            When a session is settled, by you or by its manager, and all its pull requests are
            merged, the folder that Flux made for it is removed.{' '}
            <b>Ignored files in it, such as .env, are deleted too.</b> A folder with work that is
            not at a remote stays. This applies the next time that a session is settled, on every
            box. It is on by default.
          </p>
          <SettingState {...{ change, isKnown, isUp }} />
        </>
      }
    />
  );
};
