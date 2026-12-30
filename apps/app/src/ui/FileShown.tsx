import type { ReactElement } from 'react';
import { useEffect, useRef } from 'react';

import { filesText } from '../details/files-text.ts';
import { DownloadFile } from './DownloadFile.tsx';
import type { FileProps } from './FileBody.tsx';
import { FileBody } from './FileBody.tsx';
import { Icon } from './Icon.tsx';

interface Props extends FileProps {
  // To the lists, if they are not beside it.
  back: (() => void) | undefined;
}

// One file of a session: what its agent gave the person, or one in its folder. While it is read it
// stays as it is: if it has changed since, only that is said.
export const FileShown = ({ back, ...props }: Props): ReactElement => {
  const { path, id, note, shared, size } = props.file;
  const title = useRef<HTMLHeadingElement>(null);
  const isAlone = back !== undefined;
  // The row that was pressed is gone, and had the focus. A tab that was chosen still has it.
  useEffect(() => {
    if (isAlone && document.activeElement === document.body) title.current?.focus();
  }, [isAlone]);
  const isGone = id !== undefined && shared === undefined;
  const why = isGone ? filesText.gone : filesText.tooLarge(size, shared !== undefined);
  const name = path.split('/').at(-1) ?? path;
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
      {note === undefined ? null : <p dir="auto">{note}</p>}
      {shared === undefined ? null : (
        <div>
          <DownloadFile
            parts={props.parts}
            file={{ box: shared.box, path: shared.path, name, size }}
            given={shared.version}
          />
        </div>
      )}
      {why === undefined ? (
        <FileBody
          {...props}
          name={name}
          toTitle={() => {
            title.current?.focus();
          }}
        />
      ) : (
        <p className="muted">{why}</p>
      )}
    </div>
  );
};
