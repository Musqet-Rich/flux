import type { ReactElement } from 'react';
import { useState } from 'react';

import type { RunningTurn as Running } from '../chat/running-turn.ts';
import type { SessionView } from '../connection/live-session.ts';
import { Icon } from './Icon.tsx';
import { ItemGuard } from './ItemGuard.tsx';
import { Markdown } from './Markdown.tsx';
import { Spinner } from './Spinner.tsx';

interface Props {
  view: Pick<SessionView, 'tools' | 'writing'>;
  running: Running | undefined;
  // Said if the agent does not say what it is doing.
  line: string;
  isStopping: boolean;
  stop: (turn: string) => void;
}

// No count: to an app that opens the session, or connects again, in the middle of a turn the box
// sends only the tools that run then (2-messages-versions, 2.3).
const ToolLines = ({ tools }: Pick<SessionView, 'tools'>): ReactElement => {
  const [isOpen, setOpen] = useState(false);
  return (
    <div className="act">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => {
          setOpen(!isOpen);
        }}
      >
        <Icon name="chevron" />
        <span className="ell">Latest tools of this turn</span>
      </button>
      {isOpen ? (
        <ul className="steps">
          {tools.map(({ id, name, title, state }) => (
            <li key={id}>
              {name} <code dir="auto">{title}</code>{' '}
              {state === 'done' ? null : (
                <span className="muted">
                  {state === 'running' ? <Spinner /> : null}
                  {state}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

const Written = ({ writing }: { writing: NonNullable<SessionView['writing']> }): ReactElement => (
  <div className="ag">
    <Markdown text={writing.text} isWriting />
  </div>
);

const Turn = (props: Props): ReactElement => {
  const { view, running, line, isStopping, stop } = props;
  const { tools, writing } = view;
  const turn = running?.stops;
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
      {tools.length === 0 ? null : <ToolLines tools={tools} />}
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
