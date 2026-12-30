import type { ReactElement } from 'react';
import { useCallback } from 'react';

import { filesText } from '../details/files-text.ts';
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
  parts: Pick<AppParts, 'connection' | 'downloads'>;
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

const useRead = ({ parts, session, file }: Props): ReadPart => {
  const { connection } = parts;
  const { path = file.path, box } = file.shared ?? {};
  return useCallback(
    (from) =>
      box === undefined
        ? connection.ask('files.read', { session, path, from }, session)
        : connection.ask('files.read', { box, path, from }, box),
    [connection, session, box, path],
  );
};

const DownloadWhole = ({
  reading,
  save,
}: {
  reading: OpenedFile;
  save: () => void;
}): ReactElement => (
  <button
    type="button"
    className="btn"
    aria-disabled={reading.isLoading}
    onClick={() => {
      if (!reading.isLoading) save();
    }}
  >
    Download
  </button>
);

// How it stands with one file, what is in it, and a way to keep it.
export const FileBody = (props: Props): ReactElement => {
  const { parts, file, name, when, toTitle } = props;
  const { shared } = file;
  const reading = useOpenedFile(useRead(props), when);
  const { said, isOld, again, whole } = reading;
  const isChanged =
    said !== undefined && shared?.version !== undefined && said.version !== shared.version;
  // One in a shared folder has a button of its own above, which takes a file of any size.
  const save = async (): Promise<void> => {
    if (shared !== undefined) {
      parts.downloads.start({ ...shared, name, size: file.size });
      return;
    }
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
            shared === undefined
              ? 'This file is no longer there, or may not be shown.'
              : filesText.gone
          }
        >
          {said === undefined || shared !== undefined ? null : (
            <DownloadWhole reading={reading} save={() => void save()} />
          )}
        </ReadingState>
        {isChanged ? <p className="muted">{filesText.changed}</p> : null}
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
