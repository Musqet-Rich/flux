import type { ReactElement } from 'react';

import { FileIcon } from './FileIcon.tsx';
import { Icon } from './Icon.tsx';

interface Props {
  // Of the folder that is shown.
  path: string;
  goTo: (path: string) => void;
}

// The folder that is open, and the way out of it.
export const FolderUp = ({ path, goTo }: Props): ReactElement => (
  <button
    type="button"
    className="li"
    data-path=".."
    onClick={() => {
      goTo(path.split('/').slice(0, -1).join('/'));
    }}
  >
    <Icon name="back" />
    <FileIcon name={path} type="open" />
    <span className="grow">
      <span className="unseen">Up from </span>
      <bdi>{path}</bdi>
    </span>
  </button>
);
