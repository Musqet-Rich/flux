import type { ReactElement, ReactNode } from 'react';

import type { ShownFile } from '../files/file-parts.ts';
import { sizeText } from '../files/size-text.ts';
import { FileIcon } from './FileIcon.tsx';

interface Props {
  file: Pick<ShownFile, 'name' | 'size'>;
  // How it stands, if there is anything to say.
  note: string | undefined;
  isBad: boolean;
  // What can be done about it.
  children?: ReactNode;
}

// A file by its name and its size.
export const FileRow = ({ file: { name, size }, note, isBad, children }: Props): ReactElement => (
  <div className="file">
    <FileIcon name={name} />
    <span className="grow">
      <bdi className="words">{name}</bdi> <span className="small muted">{sizeText(size)}</span>
      <output className={`small ${isBad ? 'bad' : 'muted'}`}>{note}</output>
    </span>
    {children}
  </div>
);
