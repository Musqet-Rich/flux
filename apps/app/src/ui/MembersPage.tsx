import type { ReactElement, ReactNode } from 'react';
import { useRef, useState } from 'react';

import { useLineText } from '../hooks/useLineText.ts';
import { useMembers } from '../hooks/useMembers.ts';
import type { MembersView } from '../hooks/useMembers.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { PageTop } from './PageTop.tsx';
import { RemovedNotes } from './RemovedNotes.tsx';
import { RemoveMember } from './RemoveMember.tsx';

interface Props {
  parts: AppParts;
  // `remove`: asks whether to remove this member. Nothing is done yet.
  children: (view: MembersView, remove: (member: string) => void) => ReactNode;
}

// What the pages for boxes and devices share: what is wrong with the line and what is asked about
// members, as the window is over the place for it, how removals stand, and the steps of a removal,
// which take the place of the page.
export const MembersPage = ({ parts, children }: Props): ReactElement => {
  const { connection } = parts;
  const view = useMembers(parts);
  const { text } = useLineText(parts, useWatched(connection.sessions), view.values);
  const [leaving, setLeaving] = useState<string>();
  // Of the member that was removed last, whether it was lost.
  const [wasLost, setWasLost] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const leave = (): void => {
    setLeaving(undefined);
    page.current?.focus();
  };
  return (
    <div ref={page} className="stack members" tabIndex={-1}>
      <PageTop {...{ parts }} banner={text.banner} />
      {leaving === undefined || view.membership === undefined ? (
        <>
          <RemovedNotes {...{ view, wasLost }} />
          {children(view, setLeaving)}
        </>
      ) : (
        <RemoveMember
          {...{ view }}
          membership={view.membership}
          ahead={parts.clock.ahead}
          member={leaving}
          leave={leave}
          remove={(removal, isLost) => {
            view.membership?.remove(removal);
            setWasLost(isLost);
            leave();
            // There may be another box to use.
            connection.tryNow();
          }}
        />
      )}
    </div>
  );
};
