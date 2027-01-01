import type { ReactElement } from 'react';

import type { FoundSession } from '../list/find-session.ts';
import { describeSession } from '../list/describe-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Chat } from './Chat.tsx';
import { CopySaid } from './CopySaid.tsx';
import { DetailsButton } from './DetailsButton.tsx';
import { ItemGuard } from './ItemGuard.tsx';
import { ScreenBar } from './ScreenBar.tsx';

interface Props {
  parts: AppParts;
  // Missing if the session that is open is not in the list.
  found: FoundSession | undefined;
  // Said in its place then.
  missing: string | undefined;
  isShown: boolean;
  now: number;
  mode: 'steer' | 'queue';
  released: () => void;
}

const plain = (
  <h2 className="ttl ell" tabIndex={-1} data-focus="chat">
    Session
  </h2>
);

const Heading = ({ found, now }: Pick<Props, 'found' | 'now'>): ReactElement => {
  if (found === undefined) return plain;
  const { row, standing, box, stands, isForManager } = found;
  const { repo } = describeSession(row, standing, now);
  return (
    <>
      <h2 className="ttl ell" dir="auto" tabIndex={-1} data-focus="chat">
        {row.title.trim() === '' ? 'No title' : row.title}
      </h2>
      {/* Read out when it changes, so that whoever cannot see the page knows when a turn is over. */}
      <output className={`chip ell${standing === 'needs_you' && !isForManager ? ' hot' : ''}`}>
        {stands}
        <span className="muted">
          {' '}
          · {repo ?? 'No repo'}
          {box === undefined ? null : ` on ${box}`}
        </span>
      </output>
    </>
  );
};

// The session that is open. One that cannot be drawn leaves the way back, and the list.
export const ChatScreen = (props: Props): ReactElement => {
  const { parts, found, missing, isShown, now, mode, released } = props;
  return (
    <>
      <ScreenBar
        back={parts.navigation.back}
        end={found === undefined ? null : <DetailsButton parts={parts} />}
      >
        <ItemGuard of={found?.row} instead={plain}>
          <Heading found={found} now={now} />
        </ItemGuard>
      </ScreenBar>
      {found === undefined ? (
        <p className="nothing">{missing}</p>
      ) : (
        <ItemGuard
          of={found.row}
          instead={<p className="nothing">This session cannot be shown.</p>}
        >
          <CopySaid key={found.row.session}>
            <Chat {...{ parts, found, isShown, mode, released }} />
          </CopySaid>
        </ItemGuard>
      )}
    </>
  );
};
