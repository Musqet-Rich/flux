import type { ReactElement } from 'react';

import type { MembersView } from '../hooks/useMembers.ts';
import { boxInfo } from '../model/box-info.ts';
import { accountWorry } from '../page/account-worry.ts';
import { boxWorryTexts } from '../page/box-worry-texts.ts';

interface Props {
  view: Pick<MembersView, 'values' | 'now'>;
  box: string;
}

// What the operator should know of a box, also while its row is closed.
export const BoxWorries = ({ view: { values, now }, box }: Props): ReactElement => {
  const account = accountWorry(values, box, now);
  return (
    <>
      {boxWorryTexts(boxInfo(values, box), now).map((text) => (
        <p key={text} className="small bad">
          {text}
        </p>
      ))}
      {account === undefined ? null : <p className="small">{account.full}</p>}
    </>
  );
};
