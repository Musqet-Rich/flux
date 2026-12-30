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
  return (
    <>
      <SessionModel {...{ parts, found }} />
      <Facts
        of={[
          ...sessionFacts.place(found, isAwake),
          { name: 'Cost', value: cost && costText(cost) },
          ...team,
        ]}
      />
    </>
  );
};
