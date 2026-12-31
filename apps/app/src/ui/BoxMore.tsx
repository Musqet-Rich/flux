import type { ReactElement } from 'react';

import type { MembersView } from '../hooks/useMembers.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { BoxRow } from '../page/member-rows.ts';
import { memberRows } from '../page/member-rows.ts';
import { BoxAgents } from './BoxAgents.tsx';
import { BoxName } from './BoxName.tsx';
import { BoxTerminal } from './BoxTerminal.tsx';
import { BoxUpdate } from './BoxUpdate.tsx';
import { LeftFolders } from './LeftFolders.tsx';

interface Props {
  parts: AppParts;
  view: MembersView;
  row: BoxRow;
  // Whether it is open. It is there before, as what is typed in it stays.
  isOpen: boolean;
}

// What there is to a box besides its line in the list.
export const BoxMore = ({ parts, view, row, isOpen }: Props): ReactElement => {
  const { members = [], values, now } = view;
  const { box, name, member } = row;
  return (
    <>
      <BoxName {...{ parts, box, name }} />
      <BoxUpdate {...{ parts, view, row, isOpen }} />
      <BoxAgents {...{ values, box }} />
      <BoxTerminal {...{ parts, box, name }} />
      {member === undefined ? null : (
        <p className="small muted">
          {memberRows.cameIn(member, { values, members, now })}. Id: {box}
        </p>
      )}
      {isOpen ? <LeftFolders {...{ parts, box, now }} /> : null}
    </>
  );
};
