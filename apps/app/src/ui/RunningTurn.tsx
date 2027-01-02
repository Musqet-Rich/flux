import type { ReactElement } from 'react';

import type { RunningTurn as Running } from '../chat/running-turn.ts';
import type { SessionView } from '../connection/live-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Icon } from './Icon.tsx';
import { ItemGuard } from './ItemGuard.tsx';
import { Markdown } from './Markdown.tsx';
import { Spinner } from './Spinner.tsx';
import { RunningTools } from './RunningTools.tsx';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  // The one that runs it.
  box: string;
  view: Pick<SessionView, 'tools' | 'writing'>;
  running: Running | undefined;
  // Said if the agent does not say what it is doing.
  line: string;
  isStopping: boolean;
  stop: (turn: string) => void;
}

const Written = ({ writing }: { writing: NonNullable<SessionView['writing']> }): ReactElement => (
  <div className="ag">
    <Markdown text={writing.text} isWriting />
  </div>
);

const Turn = (props: Props): ReactElement => {
  const { parts, box, view, running, line, isStopping, stop } = props;
  const { tools, writing } = view;
  const turn = running?.stops;
  const used = tools.at(-1)?.turn;
  return (
    <>
      {writing === undefined ? null : (
        <ItemGuard
          of={writing}
          instead={<p className="fact muted">What the agent is writing cannot be shown.</p>}
        >
          <Written writing={writing} />
        </ItemGuard>
      )}
      {/* Always last, as in the log, where the count comes when the turn ends. */}
      {used === undefined ? null : (
        <RunningTools key={used} {...{ parts, box, tools }} turn={used} />
      )}
      {running === undefined ? null : (
        <div className="live">
          <Spinner />
          <span className="grow ell" dir="auto">
            {isStopping ? 'Stopping' : (running.doing ?? line)}
          </span>
          {turn === undefined ? null : (
            <button
              type="button"
              className="btn"
              aria-label="Stop"
              data-press={turn}
              aria-disabled={isStopping}
              onClick={() => {
                if (!isStopping) stop(turn);
              }}
            >
              <Icon name="stop" />
            </button>
          )}
        </div>
      )}
    </>
  );
};

// What the agent is doing before it is in the log, and the button that stops it. What cannot be
// drawn of it leaves the messages and the message box.
export const RunningTurn = (props: Props): ReactElement => (
  <ItemGuard
    of={props.view}
    instead={<p className="fact muted">What the agent is doing cannot be shown.</p>}
  >
    <Turn {...props} />
  </ItemGuard>
);
