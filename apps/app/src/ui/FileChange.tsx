import type { ChangedFile, Requests } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useCallback, useEffect, useRef } from 'react';

import { changeText } from '../details/change-text.ts';
import { useReading } from '../hooks/useReading.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ChangedLines } from './ChangedLines.tsx';
import { Icon } from './Icon.tsx';
import { ReadingState } from './ReadingState.tsx';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  session: string;
  file: Pick<ChangedFile, 'path' | 'was'>;
  // Another one if it may have changed since.
  when: string;
  // To the list, if that is not beside it.
  back: (() => void) | undefined;
}

const Lines = ({ said }: { said: Requests['diff.file']['result'] }): ReactElement => (
  <>
    {said.pieces.length === 0 ? (
      <p className="muted">{changeText.noLines(said.file)}</p>
    ) : (
      <ChangedLines pieces={said.pieces} />
    )}
    {said.cut === true ? (
      <p className="small muted">There is more in this file than is shown here.</p>
    ) : null}
  </>
);

const News = ({ show }: { show: () => void }): ReactElement => (
  <span className="reading news">
    <span className="grow small">This file has changed since you opened it.</span>
    <button type="button" className="btn" onClick={show}>
      Show the newest
    </button>
  </span>
);

// What a session has changed in one file. While it is read it stays as it is: if it has changed
// again, only that is said.
export const FileChange = ({ parts, session, file, when, back }: Props): ReactElement => {
  const { connection } = parts;
  const { path, was } = file;
  const title = useRef<HTMLHeadingElement>(null);
  const isAlone = back !== undefined;
  // The row that was pressed is gone, and had the focus. A tab that was chosen still has it.
  useEffect(() => {
    if (isAlone && document.activeElement === document.body) title.current?.focus();
  }, [isAlone]);
  const ask = useCallback(
    () => connection.ask('diff.file', { session, path, was }, session),
    [connection, session, path, was],
  );
  const reading = useReading(ask, { when, isHeld: true });
  const { said, newer, showNewer } = reading;
  return (
    <div className="stack">
      {back === undefined ? null : (
        <button type="button" className="btn to-all" onClick={back}>
          <Icon name="back" />
          All files
        </button>
      )}
      <h3 ref={title} tabIndex={-1} className="path">
        <bdi>{path}</bdi>
      </h3>
      <div>
        <ReadingState
          {...{ connection, reading }}
          gone="This is no longer one of the changed files."
        >
          {said === undefined ? null : <p>{changeText.about(said.file)}</p>}
        </ReadingState>
        <output>
          {newer === undefined ? null : (
            <News
              show={() => {
                // The button goes, and has the focus.
                title.current?.focus();
                showNewer();
              }}
            />
          )}
        </output>
      </div>
      {said === undefined ? null : <Lines said={said} />}
    </div>
  );
};
