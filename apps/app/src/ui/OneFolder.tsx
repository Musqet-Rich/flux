import type { FolderFile } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useRef } from 'react';

import { filesText } from '../details/files-text.ts';
import type { FolderAsked } from '../hooks/useFolder.ts';
import { useFolder } from '../hooks/useFolder.ts';
import type { OpenInPanel } from '../hooks/useOpenFile.ts';
import { useRowFocus } from '../hooks/useRowFocus.ts';
import { fileRow } from '../page/file-row.ts';
import { FileItem } from './FileItem.tsx';
import { Icon } from './Icon.tsx';
import { ReadingState } from './ReadingState.tsx';

export interface FolderProps extends FolderAsked {
  // The row of the file that is shown beside it.
  shown: string | undefined;
  open: OpenInPanel['open'];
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
  const { parts, box, shown, open, path, from, goTo } = props;
  const { connection } = parts;
  const element = useRef<HTMLDivElement>(null);
  const reading = useFolder(props, path);
  const { said } = reading;
  const sharedAt = (at: string) => (box === undefined ? undefined : { box, path: at });
  const row = (at: string): string => fileRow({ path: at, shared: sharedAt(at) });
  // The row that led here is gone. Up again it waits for the one it came from.
  useRowFocus(element, {
    path: from === undefined ? '..' : row(from),
    isReady: from === undefined || said !== undefined,
    orFirst: true,
  });
  const item = ({ name, type, size, ...rest }: FolderFile): ReactElement => {
    const id = path === '' ? name : `${path}/${name}`;
    const isFolder = type === 'folder';
    const press = (): void => {
      if (isFolder) goTo(id);
      else open({ path: id, size, shared: sharedAt(id) });
    };
    return (
      <FileItem
        key={id}
        id={row(id)}
        {...{ name, isFolder }}
        about={filesText.about({ ...rest, name, type, size })}
        isShown={row(id) === shown}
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
