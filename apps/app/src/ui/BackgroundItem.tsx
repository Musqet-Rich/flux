import type { BackgroundWork } from '@flux/protocol';
import type { ReactElement } from 'react';

import type { TaskStop } from '../details/task-stop.ts';
import { timeAgo } from '../list/time-ago.ts';
import { Icon } from './Icon.tsx';
import { Spinner } from './Spinner.tsx';

interface Props {
  work: BackgroundWork;
  now: number;
  stop: TaskStop;
  press: () => void;
}

const sinceText = (since: number, now: number): string => {
  const ago = timeAgo(since, now);
  return ago === 'now' ? 'Started just now' : `Started ${ago} ago`;
};

// Something that goes on after the turn, and the way to stop it.
export const BackgroundItem = ({ work, now, stop, press }: Props): ReactElement => {
  const { title, since, sort } = work;
  return (
    <li data-row tabIndex={-1}>
      <Spinner />
      <div className="grow">
        {sort === 'agent' ? <b dir="auto">{title}</b> : <code dir="auto">{title}</code>}
        {typeof since === 'number' ? (
          <div className="small muted">{sinceText(since, now)}</div>
        ) : null}
        <output className={stop.isBad ? 'small bad' : 'small muted'}>{stop.text}</output>
      </div>
      <button
        type="button"
        className="btn"
        aria-label={`Stop ${title}`}
        aria-disabled={stop.isAsked}
        onClick={() => {
          if (!stop.isAsked) press();
        }}
      >
        <Icon name="stop" />
      </button>
    </li>
  );
};
