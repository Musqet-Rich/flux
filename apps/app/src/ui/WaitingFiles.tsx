import type { ReactElement } from 'react';

import type { ShownFile } from '../files/file-parts.ts';
import { wayText } from '../files/way-text.ts';
import { whyNoFiles } from '../files/why-no-files.ts';
import { useArrived } from '../hooks/useArrived.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { FileRow } from './FileRow.tsx';

export interface WaitingFilesProps {
  files: readonly ShownFile[];
  parts: Pick<AppParts, 'attached' | 'connection' | 'uploads'>;
  // The box that is to have them.
  box: string;
}

const One = ({
  file,
  parts: { attached, connection, uploads },
  box,
}: Omit<WaitingFilesProps, 'files'> & { file: ShownFile }): ReactElement => {
  const { id, name, size } = file;
  const line = useWatched(connection);
  const upload = useWatched(uploads).get(id);
  const isUp = line.state === 'ready';
  const canAsk = whyNoFiles(line, box) === undefined;
  // An empty part of an empty file would be all of it.
  const arrived = useArrived(file, connection.putPart, upload === undefined && canAsk && size > 0);
  const isBad = upload?.state === 'failed';
  return (
    <li>
      <FileRow file={file} note={wayText({ size, upload, arrived, isUp })} isBad={isBad}>
        {isBad ? (
          <button
            type="button"
            className="btn"
            aria-label={`Try again: ${name}`}
            onClick={() => {
              attached.sendAgain(id);
            }}
          >
            Try again
          </button>
        ) : null}
      </FileRow>
    </li>
  );
};

// The files of a message that the agent has not read, and how far each has come.
export const WaitingFiles = ({ files, ...rest }: WaitingFilesProps): ReactElement | null =>
  files.length === 0 ? null : (
    <ul className="files" aria-label="Files of this message">
      {files.map((file) => (
        <One key={file.id} file={file} {...rest} />
      ))}
    </ul>
  );
