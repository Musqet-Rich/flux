import type { ReactElement } from 'react';
import { useCallback } from 'react';

import type { ReadPart } from '../files/file-so-far.ts';
import { saveFile } from '../files/save-file.ts';
import type { NamedFile } from '../hooks/useOpenFile.ts';
import type { OpenedFile } from '../hooks/useOpenedFile.ts';
import { useOpenedFile } from '../hooks/useOpenedFile.ts';
import type { AppParts } from '../page/app-parts.ts';
import { FileInFull } from './FileInFull.tsx';
import { NewerFile } from './NewerFile.tsx';
import { ReadingState } from './ReadingState.tsx';

export interface FileProps {
  parts: Pick<AppParts, 'connection'>;
  session: string;
  file: NamedFile;
  // Another one if it may have changed since.
  when: string;
}

interface Props extends FileProps {
  name: string;
  // Gives the focus to the title, when what had it is gone.
  toTitle: () => void;
}

const useRead = ({ parts, session, file: { id, path } }: Props): ReadPart => {
  const { connection } = parts;
  return useCallback(
    (from) =>
      id === undefined
        ? connection.ask('files.read', { session, path, from }, session)
        : connection.ask('detail.get', { sort: 'attachment', id, from }, session),
    [connection, session, id, path],
  );
};

const Save = ({ reading, save }: { reading: OpenedFile; save: () => void }): ReactElement => (
  <button
    type="button"
    className="btn"
    aria-disabled={reading.isLoading}
    onClick={() => {
      if (!reading.isLoading) save();
    }}
  >
    Save
  </button>
);

// How it stands with one file, what is in it, and a way to keep it.
export const FileBody = (props: Props): ReactElement => {
  const { parts, file, name, when, toTitle } = props;
  // What was sent never changes.
  const reading = useOpenedFile(useRead(props), file.id === undefined ? when : undefined);
  const { said, isOld, again, whole } = reading;
  const save = async (): Promise<void> => {
    const blob = await whole();
    if (blob) saveFile(blob, name);
  };
  return (
    <>
      <div>
        <ReadingState
          connection={parts.connection}
          reading={reading}
          gone={
            file.id === undefined
              ? 'This file is no longer there, or may not be shown.'
              : 'The box of this session no longer has this file.'
          }
        >
          {said === undefined ? null : <Save reading={reading} save={() => void save()} />}
        </ReadingState>
        <output>
          {isOld ? (
            <NewerFile
              show={() => {
                toTitle();
                again();
              }}
            />
          ) : null}
        </output>
      </div>
      {said === undefined ? null : (
        <FileInFull {...{ name, reading }} file={said} save={() => void save()} />
      )}
    </>
  );
};
