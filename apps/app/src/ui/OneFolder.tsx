import type { FolderFile } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useCallback, useRef } from 'react';

import { filesText } from '../details/files-text.ts';
import { useReading } from '../hooks/useReading.ts';
import { useRowFocus } from '../hooks/useRowFocus.ts';
import type { AppParts } from '../page/app-parts.ts';
import { FileItem } from './FileItem.tsx';
import { Icon } from './Icon.tsx';
import { ReadingState } from './ReadingState.tsx';

export interface FolderProps {
  parts: Pick<AppParts, 'connection'>;
  session: string;
  // Another one if it may have changed since.
  when: string;
  // The path of the file that is shown beside it.
  shown: string | undefined;
  open: (file: { path: string; size: number | undefined }) => void;
}

interface Props extends FolderProps {
  // Of the folder, from that of the session. Empty for that one itself.
  path: string;
  // The one inside it that was open before.
  from: string | undefined;
  goTo: (path: string) => void;
}

const Up = ({ path, goTo }: Pick<Props, 'path' | 'goTo'>): ReactElement => (
  <button
    type="button"
    className="li"
    data-path=".."
    onClick={() => {
      goTo(path.split('/').slice(0, -1).join('/'));
    }}
  >
    <Icon name="back" />
    <span className="grow">
      <span className="unseen">Up from </span>
      <bdi>{path}</bdi>
    </span>
  </button>
);

// One folder of a session, with the way up and into those in it.
export const OneFolder = (props: Props): ReactElement => {
  const { parts, session, when, shown, open, path, from, goTo } = props;
  const { connection } = parts;
  const element = useRef<HTMLDivElement>(null);
  const ask = useCallback(
    () => connection.ask('files.list', { session, ...(path !== '' && { path }) }, session),
    [connection, session, path],
  );
  const reading = useReading(ask, { when, isHeld: false });
  const { said } = reading;
  // The row that led here is gone. Up again it waits for the one it came from.
  useRowFocus(element, {
    path: from ?? '..',
    isReady: from === undefined || said !== undefined,
    orFirst: true,
  });
  const item = ({ name, type, size, ...rest }: FolderFile): ReactElement => {
    const id = path === '' ? name : `${path}/${name}`;
    const isFolder = type === 'folder';
    const press = (): void => {
      if (isFolder) goTo(id);
      else open({ path: id, size });
    };
    return (
      <FileItem
        key={id}
        {...{ id, name, isFolder }}
        about={filesText.about({ ...rest, name, type, size })}
        isShown={id === shown}
        open={isFolder || type === 'file' ? press : undefined}
      />
    );
  };
  const limit = said && filesText.folderLimits(said);
  return (
    <div ref={element}>
      {path === '' ? null : <Up {...{ path, goTo }} />}
      <ReadingState
        {...{ connection, reading }}
        gone="This folder is no longer there, or may not be shown."
      />
      {said?.files.length === 0 ? <p className="muted">This folder is empty.</p> : null}
      <ul className="lis">{(said?.files ?? []).map((file) => item(file))}</ul>
      {limit === undefined ? null : <p className="small muted">{limit}</p>}
    </div>
  );
};
