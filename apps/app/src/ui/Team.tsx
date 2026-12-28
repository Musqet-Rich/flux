import type { ReactElement, ReactNode } from 'react';
import { useState } from 'react';

import type { InboxItem } from '../list/inbox.ts';
import { teamOf } from '../list/team-of.ts';
import { Icon } from './Icon.tsx';

interface Props {
  item: InboxItem;
  current: string | undefined;
  // Whether it is itself in a team that is open. Then it is just shown.
  isInside: boolean;
  children: ReactNode;
}

// Everyone below a session: folded to one line until asked for, or until one of them is open.
export const Team = ({ item, current, isInside, children }: Props): ReactElement => {
  const [chosen, setChosen] = useState<boolean>();
  const members = teamOf(item);
  const list = <ul className="kids">{children}</ul>;
  if (isInside) return list;
  const isOpen = chosen ?? members.some(({ row }) => row.session === current);
  const count = (standing: string): number =>
    members.filter((one) => one.standing === standing).length;
  const needs = count('needs_you');
  return (
    <>
      <button
        type="button"
        className="team"
        aria-expanded={isOpen}
        onClick={() => {
          setChosen(!isOpen);
        }}
      >
        <Icon name="chevron" />
        <span className="grow">
          Team of {members.length}, {count('working')} working
          {needs === 0 ? null : (
            <>
              ,{' '}
              <b className="bad">
                {needs} {needs === 1 ? 'needs' : 'need'} you
              </b>
            </>
          )}
        </span>
      </button>
      {isOpen ? list : null}
    </>
  );
};
