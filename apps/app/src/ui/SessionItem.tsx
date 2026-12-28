import type { ReactElement } from 'react';

import { describeSession } from '../list/describe-session.ts';
import type { InboxItem } from '../list/inbox.ts';
import { roleOf } from '../list/role-of.ts';
import { timeAgo } from '../list/time-ago.ts';
import { Icon } from './Icon.tsx';
import { ItemGuard } from './ItemGuard.tsx';
import { StandingDot } from './StandingDot.tsx';
import { Team } from './Team.tsx';

export interface ListActions {
  open: (session: string) => void;
  menu: (item: InboxItem, button: HTMLElement) => void;
}

interface Props {
  item: InboxItem;
  now: number;
  // The session that is open.
  current: string | undefined;
  director: string | undefined;
  actions: ListActions;
  // Whether it is shown inside the team of another.
  isMember?: boolean;
}

// The Director stays where it is, and those with a manager are for the manager to put away. While
// we do not know who the Director is, it may be anyone with a team.
const hasMenu = ({ row, team }: InboxItem, director: string | undefined): boolean => {
  if (typeof row.reportsTo === 'string') return false;
  return director === undefined ? team.length === 0 : row.session !== director;
};

const Row = ({ item, now, current, director, actions, isMember = false }: Props): ReactElement => {
  const { row, standing } = item;
  const title = row.title.trim() === '' ? 'No title' : row.title;
  const isCurrent = row.session === current;
  const isQuiet = isMember
    ? standing !== 'needs_you'
    : !['needs_you', 'finished'].includes(standing);
  return (
    <div className={`row${isCurrent ? ' sel' : ''}${isQuiet ? ' dim' : ''}`}>
      <button
        type="button"
        className="main"
        aria-current={isCurrent}
        onClick={() => {
          actions.open(row.session);
        }}
      >
        <span className="t">
          <StandingDot standing={standing} isMember={isMember} />
          <b className="ell grow" dir="auto">
            {title}
          </b>
          <span className="when small muted">
            {[roleOf(row, director), timeAgo(row.active, now)].filter(Boolean).join(' ')}
          </span>
        </span>
        <span className="s ell">{describeSession(row, standing, now).line}</span>
      </button>
      {hasMenu(item, director) ? (
        <button
          type="button"
          className="ico"
          aria-label={`Snooze or settle ${title}`}
          onClick={({ currentTarget }) => {
            actions.menu(item, currentTarget);
          }}
        >
          <Icon name="dots" />
        </button>
      ) : null}
    </div>
  );
};

// One session in the list, with its team below it.
export const SessionItem = (props: Props): ReactElement => {
  const { item, isMember = false, ...rest } = props;
  return (
    <li>
      <ItemGuard of={item} instead={<p className="empty">This session cannot be shown.</p>}>
        <Row {...props} />
      </ItemGuard>
      {item.team.length === 0 ? null : (
        <Team item={item} current={rest.current} isInside={isMember}>
          {item.team.map((one) => (
            <SessionItem key={one.row.session} {...rest} item={one} isMember />
          ))}
        </Team>
      )}
    </li>
  );
};
