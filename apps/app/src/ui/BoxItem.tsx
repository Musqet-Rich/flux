import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import type { MembersView } from '../hooks/useMembers.ts';
import type { AppParts } from '../page/app-parts.ts';
import { boxText } from '../page/box-text.ts';
import type { BoxRow } from '../page/member-rows.ts';
import { memberRows } from '../page/member-rows.ts';
import { BoxAgents } from './BoxAgents.tsx';
import { BoxName } from './BoxName.tsx';
import { BoxTerminal } from './BoxTerminal.tsx';
import { Icon } from './Icon.tsx';
import { LeftFolders } from './LeftFolders.tsx';

interface Props {
  parts: AppParts;
  view: MembersView;
  row: BoxRow;
  // Missing if it cannot be removed.
  remove: (() => void) | undefined;
}

// A box, which opens to its name and what else there is to it.
export const BoxItem = ({ parts, view, row, remove }: Props): ReactElement => {
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();
  const { members = [], values, now } = view;
  const { box, name, member } = row;
  return (
    <>
      <button
        type="button"
        className="box-row"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => {
          setIsOpen(!isOpen);
        }}
      >
        <i className={boxText.isAwake(row, view) ? 'dot ok' : 'dot off'} />
        <span className="grow">
          <b>{name}</b>
          <span className="sub small muted">{boxText.line(row, view)}</span>
        </span>
        <Icon name="chevron" />
      </button>
      <div id={id} className="box-more" hidden={!isOpen}>
        <BoxName {...{ parts, box, name }} />
        <BoxAgents {...{ values, box }} />
        <BoxTerminal {...{ parts, box, name }} />
        {member === undefined ? null : (
          <p className="small muted">
            {memberRows.cameIn(member, { values, members, now })}. Id: {box}
          </p>
        )}
        {isOpen ? <LeftFolders {...{ parts, box, now }} /> : null}
        {remove === undefined ? null : (
          <button type="button" className="btn" aria-label={`Remove ${name}`} onClick={remove}>
            Remove
          </button>
        )}
        {member !== undefined && remove === undefined ? (
          <p className="small muted">
            This is your last full box, so it cannot be removed. Add another one first.
          </p>
        ) : null}
      </div>
    </>
  );
};
