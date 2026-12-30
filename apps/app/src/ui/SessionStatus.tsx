import type { ReactElement } from 'react';
import { useId } from 'react';

import { sessionFacts } from '../details/session-facts.ts';
import { useSessionPayer } from '../hooks/useSessionPayer.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { SessionPullRequests } from './SessionPullRequests.tsx';
import { WhoPays } from './WhoPays.tsx';

interface Props {
  parts: AppParts;
  found: FoundSession;
}

// How a session stands, its pull requests, and who pays for it if that is known.
export const SessionStatus = ({ parts, found }: Props): ReactElement => {
  const payer = useSessionPayer(parts, found.row);
  const id = useId();
  return (
    <dl className="kv">
      <div>
        <dt>Status</dt>
        <dd>{sessionFacts.status(found)}</dd>
      </div>
      <SessionPullRequests {...{ parts, found }} />
      {payer === undefined ? null : (
        <div>
          <dt>{payer.title}</dt>
          <dd>
            <WhoPays id={id} lines={payer.lines} />
          </dd>
        </div>
      )}
    </dl>
  );
};
