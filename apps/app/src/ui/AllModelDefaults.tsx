import type { ReactElement } from 'react';

import { useBoxOffers } from '../hooks/useBoxOffers.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ModelDefaults } from './ModelDefaults.tsx';

// The model and effort of each agent.
export const AllModelDefaults = ({
  parts,
}: {
  parts: Pick<AppParts, 'connection' | 'changes'>;
}): ReactElement => (
  <>
    {useBoxOffers(parts).map(({ agent, boxes }) => (
      <ModelDefaults key={agent} {...{ parts, agent, boxes }} />
    ))}
  </>
);
