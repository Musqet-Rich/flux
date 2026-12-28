import type { ReactElement } from 'react';
import { useState } from 'react';

import type { RunningTurn as Running } from '../chat/running-turn.ts';
import type { SessionView } from '../connection/live-session.ts';
import { Icon } from './Icon.tsx';
import { PlainText } from './PlainText.tsx';

interface Props {
  view: Pick<SessionView, 'tools' | 'writing'>;
  running: Running | undefined;
  // Said if the agent does not say what it is doing.
  line: string;
  isStopping: boolean;
  stop: (turn: string) => void;
}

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
        <span className="ell">
          Used {tools.length} {tools.length === 1 ? 'tool' : 'tools'}
        </span>
      </button>
      {isOpen ? (
        <ul className="steps">
          {tools.map(({ id, name, title, state }) => (
            <li key={id}>
              {name} <code dir="auto">{title}</code>
              {state === 'done' ? null : <span className="muted"> {state}</span>}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

// What the agent is doing before it is in the log, and the button that stops it.
export const RunningTurn = (props: Props): ReactElement => {
  const { view, running, line, isStopping, stop } = props;
  const { tools, writing } = view;
  const turn = running?.stops;
  return (
    <>
      {tools.length === 0 ? null : <ToolLines tools={tools} />}
      {writing === undefined ? null : (
        <div className="ag">
          <PlainText text={writing.text} />
        </div>
      )}
      {running === undefined ? null : (
        <div className="live">
          <i className="dot run" />
          <span className="grow ell" dir="auto">
            {isStopping ? 'Stopping' : (running.doing ?? line)}
          </span>
          {turn === undefined ? null : (
            <button
              type="button"
              className="btn"
              aria-disabled={isStopping}
              onClick={() => {
                if (!isStopping) stop(turn);
              }}
            >
              Stop
            </button>
          )}
        </div>
      )}
    </>
  );
};
