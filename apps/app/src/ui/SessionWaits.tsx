import type { ReactElement } from 'react';

import { commandFacts } from '../chat/command-facts.ts';
import { whyWaits } from '../chat/why-waits.ts';
import { useSettledTap } from '../hooks/useSettledTap.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { FoundSignIns } from './FoundSignIns.tsx';
import { PickAccount } from './PickAccount.tsx';

export interface WaitsProps {
  parts: Pick<AppParts, 'connection' | 'clock' | 'actions' | 'answers'>;
  found: FoundSession;
  // Whether a message waits or is held.
  hasQueue: boolean;
}

// What the operator has to do before this session goes on. That it waits is read out by the
// heading of the chat.
export const SessionWaits = ({
  parts,
  found: { row },
  hasQueue,
}: WaitsProps): ReactElement | null => {
  const { connection, clock, actions } = parts;
  const { values } = useWatched(connection.values);
  const why = whyWaits(row, values, useWatched(clock), hasQueue);
  const isAsked = useWatched(connection.commands).some(
    ({ name, to, state }) =>
      name === 'session.continue' && to === row.session && !commandFacts.isLost(state),
  );
  const { take, hears } = useSettledTap(JSON.stringify([row.state?.why, why?.text, why?.goOn]));
  if (why === undefined) return null;
  const { text, command, accounts = [], goOn } = why;
  const asked = row.state?.why === 'sign_in' ? (row.state.foundSignIns ?? []) : [];
  return (
    <section className="why" aria-label="What it waits for" data-row tabIndex={-1}>
      <p>{text}</p>
      {command === undefined ? null : <code>{command}</code>}
      {asked.length === 0 ? null : <FoundSignIns {...{ parts, row }} all={asked} />}
      {accounts.length === 0 ? null : <PickAccount {...{ parts, row }} all={accounts} />}
      {goOn === undefined ? null : (
        <button
          type="button"
          className="btn"
          aria-disabled={isAsked}
          {...hears}
          onClick={() => {
            take(() => {
              if (!isAsked) actions.goOn(row.session);
            });
          }}
        >
          {goOn}
        </button>
      )}
    </section>
  );
};
