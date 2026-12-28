import type { ReactElement, ReactNode } from 'react';

interface Props {
  text: string;
  note: string;
  isBad?: boolean;
  // The buttons.
  children?: ReactNode;
}

// A message that the agent has not read, how it stands, and what can be done about it.
export const WaitingMessage = ({ text, note, isBad = false, children }: Props): ReactElement => (
  <div className="waits" data-row tabIndex={-1}>
    <p className="me words" dir="auto">
      {text}
    </p>
    <div className="acts">
      <output className={`small ${isBad ? 'bad' : 'muted'}`}>{note}</output>
      {children}
    </div>
  </div>
);
