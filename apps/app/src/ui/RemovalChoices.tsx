import type { ReactElement } from 'react';

import type { MembersView } from '../hooks/useMembers.ts';
import { memberRows } from '../page/member-rows.ts';
import type { RemovalChoice } from '../page/removal-choices.ts';

interface Props {
  view: MembersView;
  choices: readonly RemovalChoice[];
  choose: (member: string, isTicked: boolean) => void;
  isLost: boolean;
}

const kinds = { full: 'Box', limited: 'Limited box', app: 'Phone or browser' } as const;
const whyStays = {
  this_device: 'This device. It stays.',
  in_reach: 'This app is connected to it. It stays.',
} as const;

// Everyone else in the network, to go as well or to stay.
export const RemovalChoices = ({ view, choices, choose, isLost }: Props): ReactElement => {
  const { members = [], values, now } = view;
  return (
    <fieldset className="group">
      <legend>Remove these as well?</legend>
      <p className="small muted">
        Who is not ticked stays.
        {isLost ? ' Ticked are those that a box first heard of since it was lost.' : ''}
      </p>
      {choices.map(({ member, stays, isTicked }) => (
        <label key={member.id} className="pick">
          <input
            type="checkbox"
            checked={isTicked}
            disabled={stays !== undefined}
            onChange={({ target }) => {
              choose(member.id, target.checked);
            }}
          />
          <span className="grow">
            {memberRows.nameOf(values, member)}
            <span className="sub small muted">
              {stays === undefined
                ? `${kinds[member.type]}. ${memberRows.cameIn(member, { values, members, now })}. Id: ${member.id}`
                : whyStays[stays]}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
};
