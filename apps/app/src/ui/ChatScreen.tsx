import type { ReactElement } from 'react';

import type { SessionRow } from '@flux/protocol';

import { describeSession } from '../list/describe-session.ts';
import type { Standing } from '../list/standing.ts';
import { Icon } from './Icon.tsx';

interface Props {
  // Missing if the session that is open is not in the list, or none is open.
  found: { row: SessionRow; standing: Standing } | undefined;
  isOpen: boolean;
  now: number;
  back: () => void;
}

const Heading = ({ found, now }: Pick<Props, 'found' | 'now'>): ReactElement => {
  if (found === undefined) {
    return (
      <h2 className="ttl ell" tabIndex={-1} data-focus="chat">
        Session
      </h2>
    );
  }
  const { row, standing } = found;
  const { standing: words, repo } = describeSession(row, standing, now);
  return (
    <>
      <h2 className="ttl ell" dir="auto" tabIndex={-1} data-focus="chat">
        {row.title.trim() === '' ? 'No title' : row.title}
      </h2>
      <p className={`chip ell${standing === 'needs_you' ? ' hot' : ''}`}>
        {words}
        <span className="muted"> · {repo ?? 'No repo'}</span>
      </p>
    </>
  );
};

// The session that is open. The chat itself is the next slice.
export const ChatScreen = ({ found, isOpen, now, back }: Props): ReactElement => {
  if (!isOpen) return <p className="nothing">Pick a session to see it here.</p>;
  return (
    <>
      <header className="bar">
        <button type="button" className="ico phone-only" aria-label="Back" onClick={back}>
          <Icon name="back" />
        </button>
        <div className="grow">
          <Heading found={found} now={now} />
        </div>
      </header>
      <p className="nothing">
        {found === undefined
          ? 'This session is not in your list.'
          : 'Its messages cannot be shown yet.'}
      </p>
    </>
  );
};
