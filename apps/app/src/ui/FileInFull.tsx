import type { ReactElement } from 'react';
import { useMemo } from 'react';

import { filesText } from '../details/files-text.ts';
import { fileContent } from '../files/file-content.ts';
import type { SoFar } from '../files/file-so-far.ts';
import type { OpenedFile } from '../hooks/useOpenedFile.ts';
import { PictureFile } from './PictureFile.tsx';
import { WrittenFile } from './WrittenFile.tsx';

interface Props {
  name: string;
  file: SoFar;
  reading: Pick<OpenedFile, 'isLoading' | 'more' | 'whole'>;
  save: () => void;
}

// What is in a file, as far as it is here and can be shown.
export const FileInFull = ({ name, file, reading, save }: Props): ReactElement => {
  const { isLoading, more } = reading;
  const content = useMemo(() => fileContent(file.parts), [file.parts]);
  if (file.size === 0) return <p className="muted">This file is empty.</p>;
  // It may have grown since it was given.
  const why = filesText.tooLarge(file.size, true);
  if (why !== undefined) return <p className="muted">{why}</p>;
  if (content.is === 'picture') {
    return <PictureFile {...{ name, reading, save }} parts={file.parts} />;
  }
  if (content.is === 'other') {
    return <p className="muted">This kind of file is not shown here. Download it to open it.</p>;
  }
  const part = filesText.howMuch(file);
  return (
    <>
      <WrittenFile {...{ name, content }} />
      {part === undefined ? null : (
        <div className="reading">
          <output className="grow small muted">{part}</output>
          <button type="button" className="btn" aria-disabled={isLoading} onClick={more}>
            Show more
          </button>
        </div>
      )}
    </>
  );
};
