import type { ReactElement } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import { BackgroundFolds } from './BackgroundFolds.tsx';
import { ContextFold } from './ContextFold.tsx';
import type { TabProps } from './DetailsTabs.tsx';
import { DirectorStays } from './DirectorStays.tsx';
import { PutAway } from './PutAway.tsx';
import { RowFocus } from './RowFocus.tsx';
import { SessionFold } from './SessionFold.tsx';
import { SessionStatus } from './SessionStatus.tsx';

// The first there is to know of a session: how it stands, who pays, what it runs on, and what it
// left running.
export const Overview = ({ parts, found, released, toTitle }: TabProps): ReactElement => {
  const { boxes } = useWatched(parts.connection.boxes);
  const isAwake = boxes.find(({ box }) => box === found.row.owner)?.awake;
  return (
    <RowFocus rows="details" otherwise={toTitle}>
      <div className="stack" data-rows="details">
        <SessionStatus {...{ parts, found }} />
        <PutAway {...{ parts, found, released }} />
        <DirectorStays {...{ parts, found }} />
        <div className="folds">
          <SessionFold {...{ parts, found, isAwake }} />
          <ContextFold {...{ parts, found }} />
          <BackgroundFolds {...{ parts, found, isAwake }} />
        </div>
      </div>
    </RowFocus>
  );
};
