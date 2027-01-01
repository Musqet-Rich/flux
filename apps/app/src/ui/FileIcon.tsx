import type { ReactElement } from 'react';

import type { FileKind } from '../files/file-kind.ts';
import { fileKind } from '../files/file-kind.ts';
import { fileDrawings } from './file-drawings.ts';

interface Props {
  // Its name, or its path.
  name: string;
  // What it is, if it is not simply a file. `open` is the folder one is in.
  type?: string | undefined;
}

const kindOf = ({ name, type = 'file' }: Props): FileKind => {
  if (type === 'file') return fileKind(name);
  if (type === 'open') return 'open';
  // A repo in another one is a folder too. Of a link its name does not say where it leads.
  return type === 'folder' || type === 'repo' ? 'folder' : 'plain';
};

// Stands before the name of a file in a list. Says nothing to a screen reader: the name does.
export const FileIcon = (props: Props): ReactElement => (
  <svg className="icon icon-file" viewBox="0 0 256 256" aria-hidden="true">
    <path d={fileDrawings[kindOf(props)]} />
  </svg>
);
