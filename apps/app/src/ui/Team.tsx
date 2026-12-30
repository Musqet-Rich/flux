import type { ReactElement, ReactNode } from 'react';

import { useTeamFold } from '../hooks/useTeamFold.ts';
import type { InboxItem } from '../list/inbox.ts';
import { teamOf } from '../list/team-of.ts';
import type { OpenTeams } from '../page/open-teams.ts';
import { Icon } from './Icon.tsx';

interface Props {
  item: InboxItem;
  current: string | undefined;
  teams: OpenTeams;
  children: ReactNode;
}

// Everyone below a session that is in no team itself: folded to one line until asked for, or until
// one of them is opened.
export const Team = ({ item, current, teams, children }: Props): ReactElement => {
  const members = teamOf(item);
  const opened = members.find(({ row }) => row.session === current)?.row.session;
  const { isOpen, toggle } = useTeamFold(teams, item.row.session, opened);
  const working = members.filter(({ standing }) => standing === 'working').length;
  const needs = members.filter(({ needsYou }) => needsYou).length;
  return (
    <>
      <button type="button" className="team" aria-expanded={isOpen} onClick={toggle}>
        <Icon name="chevron" />
        <span className="grow">
          Team of {members.length}, {working} working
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
      {isOpen ? <ul className="kids">{children}</ul> : null}
    </>
  );
};
