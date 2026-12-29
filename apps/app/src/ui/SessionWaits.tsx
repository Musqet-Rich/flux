import type { ReactElement } from 'react';

import { whyWaits } from '../chat/why-waits.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';

interface Props {
  parts: Pick<AppParts, 'connection' | 'clock' | 'actions'>;
  found: FoundSession;
}

// What the operator has to do before the messages of this session are read. That it waits is read
// out by the heading of the chat.
export const SessionWaits = ({ parts, found: { row } }: Props): ReactElement | null => {
  const { connection, clock, actions } = parts;
  const { values } = useWatched(connection.values);
  const why = whyWaits(row, values, useWatched(clock));
  if (why === undefined) return null;
  return (
    <section className="why" aria-label="What it waits for">
      <p>{why.text}</p>
      {why.command === undefined ? null : <code>{why.command}</code>}
      {why.canLook ? (
        <button
          type="button"
          className="btn"
          onClick={() => {
            actions.goOn(row.session);
          }}
        >
          Look again
        </button>
      ) : null}
    </section>
  );
};
