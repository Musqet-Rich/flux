import type { ReactElement } from 'react';

import { commandFacts } from '../chat/command-facts.ts';
import { whyWaits } from '../chat/why-waits.ts';
import type { CommandState } from '../connection/commander.ts';
import { useSettledTap } from '../hooks/useSettledTap.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { FoundSignIns } from './FoundSignIns.tsx';
import { PickAccount } from './PickAccount.tsx';

// How "go on" stands while its box does not have it.
const onItsWay = (state: CommandState | undefined, isUp: boolean): string | null => {
  if (state?.state === 'sending' && !isUp) return 'Waits for a connection. Keep this page open.';
  return state?.state === 'accepted' ? 'Waits for its box.' : null;
};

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
  const isUp = useWatched(connection).state === 'ready';
  const sent = useWatched(connection.commands).find(
    ({ name, to, state }) =>
      name === 'session.continue' && to === row.session && !commandFacts.isLost(state),
  );
  const { take, hears } = useSettledTap(JSON.stringify([row.state?.why, why?.text, why?.goOn]));
  if (why === undefined) return null;
  const { text, command, accounts = [], goOn } = why;
  const isAsked = sent !== undefined;
  // It is another question once the session has worked in between.
  const asked = `${row.session} ${String(row.state?.since)}`;
  const found = row.state?.why === 'sign_in' ? (row.state.foundSignIns ?? []) : [];
  return (
    <section className="why" aria-label="What it waits for" data-row tabIndex={-1}>
      <p>{text}</p>
      {command === undefined ? null : <code>{command}</code>}
      {found.length === 0 ? null : <FoundSignIns {...{ parts, row, asked }} all={found} />}
      {accounts.length === 0 ? null : <PickAccount {...{ parts, row, asked }} all={accounts} />}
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
      <output className="small muted">{onItsWay(sent?.state, isUp)}</output>
    </section>
  );
};
