import type { ReactElement } from 'react';

import type { Removal } from '../connection/seam.ts';
import type { MembersView } from '../hooks/useMembers.ts';
import { useSettledTap } from '../hooks/useSettledTap.ts';
import { memberRows } from '../page/member-rows.ts';
import { AfterLoss } from './AfterLoss.tsx';
import { AnswerButton } from './AnswerButton.tsx';
import { StepTitle } from './StepTitle.tsx';

interface Props {
  name: string;
  view: MembersView;
  removal: Removal;
  isLost: boolean;
  remove: () => void;
  goBack: () => void;
}

// The second step of a removal, as nothing brings a member back.
export const RemovalSure = (props: Props): ReactElement => {
  const { name, view, removal, isLost, remove, goBack } = props;
  const { members, values } = view;
  const others = removal.members.length - 1;
  const { take, hears } = useSettledTap(removal.members.join(' '));
  const more = others === 0 ? '' : ` and ${others === 1 ? 'one other' : `${others} others`}`;
  return (
    <div className="stack" {...hears}>
      <StepTitle text={`Remove ${name}${more} for good?`} />
      <ul className="gone">
        {removal.members.map((id) => (
          <li key={id}>
            {memberRows.nameOfId(values, members, id)}
            <span className="sub small muted">Id: {id}</span>
          </li>
        ))}
      </ul>
      <p>
        All your boxes shut it out. To come back, it has to be added again. What it has copied it
        keeps, and what it did before stays done.
      </p>
      {isLost ? <AfterLoss /> : null}
      <div className="acts">
        <AnswerButton
          label="Yes, remove"
          choose={() => {
            take(remove);
          }}
        />
        <AnswerButton
          label="Go back"
          choose={() => {
            take(goBack);
          }}
        />
      </div>
    </div>
  );
};
