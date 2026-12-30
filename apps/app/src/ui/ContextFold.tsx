import type { ReactElement } from 'react';

import { contextNow } from '../details/context-now.ts';
import { useSessionContext } from '../hooks/useSessionContext.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ClearContext } from './ClearContext.tsx';
import { CompactNow } from './CompactNow.tsx';
import { Facts } from './Facts.tsx';
import { Fold } from './Fold.tsx';

interface Props {
  parts: AppParts;
  found: FoundSession;
}

// How much the agent of a session holds, where it compacts, and what can be done about it.
export const ContextFold = ({ parts, found }: Props): ReactElement => {
  const { setting, compacting, clearing } = useSessionContext(parts, found);
  return (
    <Fold {...{ parts }} name="Context" about={contextNow.about(found.row, setting)}>
      <Facts of={contextNow.facts(found.row, setting)} />
      <CompactNow {...{ parts, found, compacting }} />
      <ClearContext {...{ parts, found, clearing }} />
    </Fold>
  );
};
