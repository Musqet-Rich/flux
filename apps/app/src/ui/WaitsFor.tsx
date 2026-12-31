import type { ReactElement } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import { titleText } from '../list/title-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { SessionLink } from './SessionLink.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'navigation'>;
  sessions: readonly string[];
}

// The sessions in which something runs that an update waits for.
export const WaitsFor = ({ parts, sessions }: Props): ReactElement | null => {
  const { sessions: rows } = useWatched(parts.connection.sessions);
  if (sessions.length === 0) return null;
  return (
    <ul className="waits-for" aria-label="It waits for">
      {sessions.map((session) => {
        const row = rows.find((one) => one.session === session);
        return (
          <li key={session}>
            <SessionLink
              {...{ parts, session }}
              title={row && titleText(row.title)}
              instead="A session that is not in your list"
            />
          </li>
        );
      })}
    </ul>
  );
};
