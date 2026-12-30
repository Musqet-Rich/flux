import type { ReactElement } from 'react';

import type { MembersView } from '../hooks/useMembers.ts';
import type { RemovalChoice } from '../page/removal-choices.ts';
import { LostSince } from './LostSince.tsx';
import { RemovalChoices } from './RemovalChoices.tsx';
import { StepTitle } from './StepTitle.tsx';

interface Props {
  name: string;
  // Its id, as two can have the same name.
  member: string;
  view: MembersView;
  choices: readonly RemovalChoice[];
  choose: (member: string, isTicked: boolean) => void;
  isLost: boolean;
  setIsLost: (isLost: boolean) => void;
  since: number | undefined;
  setSince: (since: number | undefined) => void;
  // With what is ticked no full box would be left.
  leavesNone: boolean;
  goOn: () => void;
  leave: () => void;
}

// The first step of a removal: whether the member was lost, and who else goes.
export const RemovalAsked = (props: Props): ReactElement => {
  const { name, member, view, choices, choose, leavesNone, goOn, leave } = props;
  const { isLost, setIsLost, since, setSince } = props;
  const cannot = leavesNone || (isLost && since === undefined);
  return (
    <>
      <StepTitle text={`Remove ${name}?`} />
      <p className="small muted">Id: {member}</p>
      <LostSince {...{ isLost, setIsLost, since, setSince }} />
      {choices.length === 0 ? null : <RemovalChoices {...{ view, choices, choose, isLost }} />}
      {leavesNone ? (
        <p className="bad">One full box has to stay. Untick one, or add another box first.</p>
      ) : null}
      <div className="acts">
        <button type="button" className="btn" disabled={cannot} onClick={goOn}>
          Go on
        </button>
        <button type="button" className="btn" onClick={leave}>
          Cancel
        </button>
      </div>
    </>
  );
};
