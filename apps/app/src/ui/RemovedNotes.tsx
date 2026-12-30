import type { ReactElement } from 'react';
import { useState } from 'react';

import type { MembersView } from '../hooks/useMembers.ts';
import { memberRows } from '../page/member-rows.ts';
import { AfterLoss } from './AfterLoss.tsx';

interface Props {
  view: Pick<MembersView, 'removed' | 'values'>;
  // The last one was lost or stolen.
  wasLost: boolean;
}

// How the removals of this app stand: each until a box has it, and those done while the page is open.
// The place is always there, or a screen reader would not hear what comes into it.
export const RemovedNotes = ({ view: { removed, values }, wasLost }: Props): ReactElement => {
  const [before] = useState(
    () => new Set(removed.flatMap(({ member, isKnown }) => (isKnown ? [member.id] : []))),
  );
  const shown = removed.filter(({ member }) => !before.has(member.id));
  const names = (isDone: boolean): string =>
    shown
      .filter(({ isKnown }) => isKnown === isDone)
      .map(({ member }) => memberRows.nameOf(values, member))
      .join(', ');
  const [open, done] = [names(false), names(true)];
  return (
    <output>
      {open === '' ? null : (
        <p className="note bad">
          Removal not confirmed yet: {open}. This app has stopped using what you removed, but it is
          not known whether another box has heard of it. Open Flux here with a connection until this
          says Removed.
        </p>
      )}
      {done === '' ? null : (
        <p className="note">
          Removed: {done}. Each of your other boxes learns of it when an app next reaches it.
        </p>
      )}
      {wasLost && shown.length > 0 ? <AfterLoss /> : null}
    </output>
  );
};
