import type { ReactElement } from 'react';

import { costText } from '../details/cost-text.ts';
import { sessionFacts } from '../details/session-facts.ts';
import { useSessionCost } from '../hooks/useSessionCost.ts';
import { useTeamFacts } from '../hooks/useTeamFacts.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Facts } from './Facts.tsx';
import { SessionModel } from './SessionModel.tsx';

interface Props {
  parts: AppParts;
  found: FoundSession;
  isAwake: boolean | undefined;
}

// What a session runs on, where, and what it has cost.
export const SessionFacts = ({ parts, found, isAwake }: Props): ReactElement => {
  const cost = useSessionCost(parts, found);
  const team = useTeamFacts(parts, found.row);
  // Its box is only asked once this is open. The line is there before the answer, or that would push down
  // what stands below it, under a finger too.
  const hasBegun = found.row.state?.turn?.id !== undefined;
  // Such as after a first turn that the account did not let begin.
  const none = cost?.isWhole === true ? 'Nothing yet' : 'Not known yet';
  const spent = (cost && costText(cost.said)) ?? (hasBegun ? none : undefined);
  return (
    <>
      <SessionModel {...{ parts, found }} />
      <Facts
        of={[...sessionFacts.place(found, isAwake), { name: 'Cost', value: spent }, ...team]}
      />
    </>
  );
};
