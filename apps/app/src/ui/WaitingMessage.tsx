import type { ReactElement, ReactNode } from 'react';

import { Markdown } from './Markdown.tsx';
import type { WaitingFilesProps } from './WaitingFiles.tsx';
import { WaitingFiles } from './WaitingFiles.tsx';

interface Props {
  text: string;
  // What it answers.
  reply?: ReactNode;
  // Any other stands where the messages of others stand.
  isOperators?: boolean;
  files?: WaitingFilesProps | undefined;
  note: string;
  isBad?: boolean;
  // The buttons.
  children?: ReactNode;
}

// A message that the agent has not read, how it stands, and what can be done about it.
export const WaitingMessage = ({
  text,
  reply,
  isOperators = true,
  files,
  note,
  isBad = false,
  children,
}: Props): ReactElement => (
  <div className={isOperators ? 'waits' : 'waits order'} data-row tabIndex={-1}>
    {reply}
    {text === '' ? null : (
      <div className={isOperators ? 'me' : 'them'}>
        <div className="ag">
          <Markdown text={text} by={isOperators ? 'person' : 'agent'} />
        </div>
      </div>
    )}
    {files ? <WaitingFiles {...files} /> : null}
    <div className="acts">
      <output className={`small ${isBad ? 'bad' : 'muted'}`}>{note}</output>
      {children}
    </div>
  </div>
);
