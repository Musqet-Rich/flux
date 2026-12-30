import type { ReactElement, ReactNode } from 'react';

import type { WaitingFilesProps } from './WaitingFiles.tsx';
import { WaitingFiles } from './WaitingFiles.tsx';

interface Props {
  text: string;
  files?: WaitingFilesProps | undefined;
  note: string;
  isBad?: boolean;
  // The buttons.
  children?: ReactNode;
}

// A message that the agent has not read, how it stands, and what can be done about it.
export const WaitingMessage = ({
  text,
  files,
  note,
  isBad = false,
  children,
}: Props): ReactElement => (
  <div className="waits" data-row tabIndex={-1}>
    {text === '' ? null : (
      <p className="me words" dir="auto">
        {text}
      </p>
    )}
    {files ? <WaitingFiles {...files} /> : null}
    <div className="acts">
      <output className={`small ${isBad ? 'bad' : 'muted'}`}>{note}</output>
      {children}
    </div>
  </div>
);
