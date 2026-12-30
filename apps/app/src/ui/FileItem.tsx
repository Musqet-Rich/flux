import type { ReactElement } from 'react';

import { Icon } from './Icon.tsx';

interface Props {
  // By which it is found again, to give it the focus.
  id: string;
  name: string;
  about: string;
  note?: string | undefined;
  isFolder?: boolean;
  isShown?: boolean;
  // Missing if there is nothing to open.
  open?: (() => void) | undefined;
}

// A file or a folder in a list.
export const FileItem = (props: Props): ReactElement => {
  const { id, name, about, note, isFolder = false, isShown = false, open } = props;
  const inside = (
    <>
      <span className="grow">
        <bdi>{name}</bdi>{' '}
        {note === undefined ? null : (
          <span className="sub small muted" dir="auto">
            {note}
          </span>
        )}
      </span>{' '}
      <span className="small muted">
        {isFolder ? <span className="unseen">{about}</span> : about}
      </span>
      {isFolder ? <Icon name="chevron" /> : null}
    </>
  );
  return (
    <li>
      {open === undefined ? (
        <div className="li is-still">{inside}</div>
      ) : (
        <button
          type="button"
          className="li"
          data-path={id}
          aria-current={isShown ? 'true' : undefined}
          onClick={open}
        >
          {inside}
        </button>
      )}
    </li>
  );
};
