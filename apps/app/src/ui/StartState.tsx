import type { ReactElement } from 'react';

import type { BoxChoice } from '../new/box-choices.ts';
import type { Starting } from '../new/new-session.ts';
import { startText } from '../new/start-text.ts';

interface Props {
  all: readonly BoxChoice[];
  starting: Starting;
  // Whether there is a line to any box.
  isUp: boolean;
  // The title of the one there is now.
  director: string | undefined;
  withdraw: () => void;
}

// How the start of a session stands, and the way to take it back while its box has not begun.
export const StartState = ({ all, starting, isUp, director, withdraw }: Props): ReactElement => {
  const box = all.find((one) => starting.is !== 'nothing' && one.box === starting.box);
  const isAwake = isUp && box?.isAwake === true;
  const said = startText(starting, box?.name ?? 'The box', { isUp, isAwake, director });
  const canWithdraw =
    starting.is === 'sent' && !starting.isWithdrawn && starting.state !== 'no_answer' && !isAwake;
  return (
    <div className="starting">
      <output className={said === undefined ? undefined : `note${said.isBad ? ' bad' : ''}`}>
        {said?.text}
      </output>
      {canWithdraw ? (
        <button type="button" className="btn" onClick={withdraw}>
          Don&apos;t start it
        </button>
      ) : null}
    </div>
  );
};
