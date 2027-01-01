import type { ComponentProps, KeyboardEvent, ReactElement } from 'react';

import type { InboxItem } from '../list/inbox.ts';
import { roleOf } from '../list/role-of.ts';
import { rowLine } from '../list/row-line.ts';
import { timeAgo } from '../list/time-ago.ts';
import type { DropMark } from '../page/drop-mark.ts';
import { Icon } from './Icon.tsx';
import { ItemGuard } from './ItemGuard.tsx';
import { StandingDot } from './StandingDot.tsx';
import { Team } from './Team.tsx';

export interface ListActions {
  open: (session: string) => void;
  menu: (item: InboxItem, button: HTMLElement) => void;
  canRename: (row: InboxItem['row']) => boolean;
  teams: ComponentProps<typeof Team>['teams'];
  // By one: up is -1, and down 1.
  move: (session: string, by: number) => void;
}

interface Props {
  item: InboxItem;
  now: number;
  // The session that is open.
  current: string | undefined;
  director: string | undefined;
  actions: ListActions;
  // Where a row that is dragged would go.
  mark?: DropMark | null | undefined;
  // Whether it is shown inside the team of another.
  isMember?: boolean;
}

const steps: ReadonlyMap<string, number> = new Map([
  ['ArrowUp', -1],
  ['ArrowDown', 1],
]);

const movesWith =
  (session: string, actions: ListActions) =>
  (event: KeyboardEvent): void => {
    const by = steps.get(event.key);
    if (by === undefined || !event.altKey) return;
    event.preventDefault();
    actions.move(session, by);
  };

const Row = (props: Props): ReactElement => {
  const { item, now, current, director, actions, isMember = false } = props;
  const { row, standing } = item;
  const title = row.title.trim() === '' ? 'No title' : row.title;
  const isCurrent = row.session === current;
  const isForManager = standing === 'needs_you' && !item.needsYou;
  const isQuiet = isMember ? !item.needsYou : !['needs_you', 'finished'].includes(standing);
  return (
    <div className={`row${isCurrent ? ' sel' : ''}${isQuiet ? ' dim' : ''}`}>
      <button
        type="button"
        className="main"
        aria-current={isCurrent}
        aria-keyshortcuts={item.canMove ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
        onClick={() => {
          actions.open(row.session);
        }}
        onKeyDown={movesWith(row.session, actions)}
      >
        <span className="t">
          <StandingDot standing={standing} isForManager={isMember && !item.needsYou} />
          <b className="ell grow" dir="auto">
            {title}
          </b>
          <span className="when small muted">
            {[roleOf(row, director), timeAgo(row.active, now)].filter(Boolean).join(' ')}
          </span>
        </span>
        <span className="s ell" dir="auto">
          {rowLine.text(item, now, isForManager)}
        </span>
      </button>
      {item.canPutAway || actions.canRename(row) ? (
        <button
          type="button"
          className="ico"
          aria-label={`More for ${title}`}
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

// Its team. That of a member is just shown, as it is inside one that is unfolded.
const Below = ({ item, isMember, ...rest }: Omit<Props, 'mark'>): ReactElement => {
  const all = item.team.map((one) => (
    <SessionItem key={one.row.session} {...rest} item={one} isMember />
  ));
  if (isMember === true) return <ul className="kids">{all}</ul>;
  return (
    <Team item={item} current={rest.current} teams={rest.actions.teams}>
      {all}
    </Team>
  );
};

// One session in the list, with its team below it.
export const SessionItem = (props: Props): ReactElement => {
  const { item, isMember = false, mark, ...rest } = props;
  const { row } = item;
  return (
    <li
      data-session={row.session}
      data-drop={mark?.beside === row.session ? mark.side : undefined}
      data-dragged={mark?.session === row.session ? true : undefined}
    >
      <ItemGuard of={item} instead={<p className="empty">This session cannot be shown.</p>}>
        <Row {...props} />
      </ItemGuard>
      {item.team.length === 0 ? null : <Below {...rest} {...{ item, isMember }} />}
    </li>
  );
};
