import type { ComponentProps, ReactElement } from 'react';

import { countGroups } from '../list/count-groups.ts';
import type { DeletedSession } from '../list/deleted-sessions.ts';
import type { Inbox } from '../list/inbox.ts';
import { needsText } from '../list/needs-text.ts';
import type { DropMark } from '../page/drop-mark.ts';
import { DeletedGroup } from './DeletedGroup.tsx';
import { FocusKeeper } from './FocusKeeper.tsx';
import { SessionGroup } from './SessionGroup.tsx';
import type { ListActions } from './SessionItem.tsx';

interface Props {
  inbox: Inbox;
  deleted: readonly DeletedSession[];
  restore: ComponentProps<typeof DeletedGroup>['restore'];
  now: number;
  current: string | undefined;
  director: string | undefined;
  actions: ListActions;
  mark?: DropMark | null | undefined;
}

// The four parts of the list, and what was deleted.
export const SessionGroups = ({ inbox, deleted, restore, ...shared }: Props): ReactElement => {
  const { needs, working, snoozed, settled } = inbox;
  const counts = countGroups(inbox);
  return (
    <FocusKeeper>
      <SessionGroup
        title="Needs you"
        items={needs}
        count={counts.needs}
        isHot
        empty={needsText(inbox)}
        {...shared}
      />
      <SessionGroup title="Working" items={working} count={counts.working} {...shared} />
      {snoozed.length === 0 ? null : (
        <SessionGroup title="Snoozed" items={snoozed} count={counts.snoozed} isFolded {...shared} />
      )}
      <SessionGroup title="Settled" items={settled} count={counts.settled} isFolded {...shared} />
      {deleted.length === 0 ? null : <DeletedGroup {...{ deleted, restore }} />}
    </FocusKeeper>
  );
};
