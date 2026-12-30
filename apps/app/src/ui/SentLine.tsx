import type { SentFile } from '@flux/protocol';
import type { ReactElement } from 'react';

import { filesText } from '../details/files-text.ts';
import { sizeText } from '../files/size-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { DownloadFile } from './DownloadFile.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'downloads'>;
  // The box that has it.
  box: string;
  file: SentFile;
}

// A file that the agent gave the person, as one line of the chat. It only points to the shared folder of
// the box, and a press downloads it from there.
export const SentLine = ({ parts, box, file }: Props): ReactElement => {
  const { name, size, note, path, version } = file;
  const about = (
    <span className="grow">
      <span className="unseen">A file for you: </span>
      <bdi className="words">{name}</bdi> <span className="small muted">{sizeText(size)}</span>{' '}
      {(note ?? null) === null ? null : (
        <span className="sub small muted" dir="auto">
          {note}
        </span>
      )}
    </span>
  );
  return (
    <div className="sent-file">
      {typeof path === 'string' ? (
        <DownloadFile
          parts={parts}
          file={{ box, path, name, size }}
          given={typeof version === 'string' ? version : undefined}
        >
          {about}
        </DownloadFile>
      ) : (
        <>
          <div className="file">{about}</div>
          <p className="small muted">{filesText.gone}</p>
        </>
      )}
    </div>
  );
};
