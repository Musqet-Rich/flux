import type { ReactElement } from 'react';

import { commandFacts } from '../chat/command-facts.ts';
import type { WhyWaits } from '../chat/why-waits.ts';
import type { CommandState } from '../connection/commander.ts';
import { useSettledTap } from '../hooks/useSettledTap.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';

interface Props {
  parts: Pick<AppParts, 'connection' | 'actions'>;
  row: FoundSession['row'];
  why: Pick<WhyWaits, 'text' | 'goOn'>;
}

// How "go on" stands while its box does not have it.
const onItsWay = (state: CommandState | undefined, isUp: boolean): string | null => {
  if (state?.state === 'sending' && !isUp) return 'Waits for a connection. Keep this page open.';
  return state?.state === 'accepted' ? 'Waits for its box.' : null;
};

// Has the box of a session look again at what it waits for, if that helps.
export const GoOn = ({ parts, row, why: { text, goOn } }: Props): ReactElement => {
  const { connection, actions } = parts;
  const isUp = useWatched(connection).state === 'ready';
  const sent = useWatched(connection.commands).find(
    ({ name, to, state }) =>
      name === 'session.continue' && to === row.session && !commandFacts.isLost(state),
  );
  const isAsked = sent !== undefined;
  const { take, hears } = useSettledTap(JSON.stringify([row.state?.why, text, goOn]));
  return (
    <>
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
    </>
  );
};
