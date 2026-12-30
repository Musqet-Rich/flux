import type { ReactElement } from 'react';

import type { NewUnder } from '../hooks/useNewUnder.ts';
import { OptField } from './OptField.tsx';

interface Props {
  team: NewUnder;
  isStill: boolean;
}

// Whom a new session reports to. It stays so for good.
export const NewReportsTo = ({ team, isStill }: Props): ReactElement => (
  <div className="opts">
    <OptField
      label="Reports to"
      value={team.value}
      options={team.options}
      isOff={isStill}
      pick={team.pick}
    />
  </div>
);
