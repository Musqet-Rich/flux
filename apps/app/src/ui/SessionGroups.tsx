import type { ReactElement } from 'react';

import { countGroups } from '../list/count-groups.ts';
import type { Inbox } from '../list/inbox.ts';
import { FocusKeeper } from './FocusKeeper.tsx';
import { SessionGroup } from './SessionGroup.tsx';
import type { ListActions } from './SessionItem.tsx';

interface Props {
  inbox: Inbox;
  now: number;
  current: string | undefined;
  director: string | undefined;
  actions: ListActions;
}

// The four parts of the list.
export const SessionGroups = ({ inbox, ...shared }: Props): ReactElement => {
  const { needs, working, snoozed, settled } = inbox;
  const counts = countGroups(inbox);
  return (
    <FocusKeeper>
      <SessionGroup
        title="Needs you"
        items={needs}
        count={counts.needs}
        isHot
        empty="Nothing needs you."
        {...shared}
      />
      <SessionGroup title="Working" items={working} count={counts.working} {...shared} />
      {snoozed.length === 0 ? null : (
        <SessionGroup title="Snoozed" items={snoozed} count={counts.snoozed} isFolded {...shared} />
      )}
      <SessionGroup title="Settled" items={settled} count={counts.settled} isFolded {...shared} />
    </FocusKeeper>
  );
};
