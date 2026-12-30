import type { ReactElement } from 'react';
import { useState } from 'react';

import type { Membership, Removal } from '../connection/seam.ts';
import type { MembersView } from '../hooks/useMembers.ts';
import { memberRows } from '../page/member-rows.ts';
import { removalChoices } from '../page/removal-choices.ts';
import { GoneAlready } from './GoneAlready.tsx';
import { RemovalAsked } from './RemovalAsked.tsx';
import { RemovalSure } from './RemovalSure.tsx';

interface Props {
  view: MembersView;
  membership: Membership;
  // By how many milliseconds the clock of the box is later than ours.
  ahead: () => number;
  member: string;
  leave: () => void;
  remove: (removal: Removal, isLost: boolean) => void;
}

// Removing a member, in two steps: whether it was lost and who goes with it, and then whether that is
// really meant (3-security, 3.3).
export const RemoveMember = (props: Props): ReactElement => {
  const { view, membership, ahead, member, leave, remove } = props;
  const { members = [], values, inReach } = view;
  const [isLost, setIsLost] = useState(false);
  // By our own clock.
  const [since, setSince] = useState<number>();
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [isSure, setIsSure] = useState(false);
  const one = members.find(({ id }) => id === member);
  if (one === undefined) return <GoneAlready leave={leave} />;
  const from = isLost && since !== undefined ? since + ahead() : undefined;
  const { self } = membership;
  const choices = removalChoices.list({ members, member, self, inReach, since: from, chosen });
  const removal = removalChoices.removal(member, choices);
  const name = memberRows.nameOf(values, one);
  const leavesNone = removalChoices.leavesNone(members, removal);
  // Another full box may have been removed somewhere else meanwhile.
  if (isSure && !leavesNone) {
    return (
      <RemovalSure
        {...{ name, view, removal, isLost }}
        remove={() => {
          remove(removal, isLost);
        }}
        goBack={() => {
          setIsSure(false);
        }}
      />
    );
  }
  return (
    <RemovalAsked
      {...{ name, view, choices, isLost, setIsLost, since, setSince, leavesNone, leave }}
      member={member}
      choose={(id, isTicked) => {
        setChosen(new Map([...chosen, [id, isTicked]]));
      }}
      goOn={() => {
        setIsSure(true);
      }}
    />
  );
};
