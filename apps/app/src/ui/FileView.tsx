import type { ReactElement } from 'react';

import { reasonOf } from '../chat/reason-of.ts';
import type { ReadFile, ShownFile } from '../files/file-parts.ts';
import { mayBePicture } from '../files/may-be-picture.ts';
import { saveFile } from '../files/save-file.ts';
import type { OpenFile } from '../hooks/useFile.ts';
import { useFile } from '../hooks/useFile.ts';
import { useInSight } from '../hooks/useInSight.ts';
import { FileRow } from './FileRow.tsx';
import { Icon } from './Icon.tsx';
import { PictureView } from './PictureView.tsx';

interface Props {
  file: ShownFile;
  session: string;
  readFile: ReadFile;
}

const noteOf = (state: OpenFile['state'], code: OpenFile['code']): string | undefined => {
  if (state === 'loading') return 'Loading';
  if (state !== 'failed') return undefined;
  return code === 'not_found'
    ? 'Your box does not have this file, or not all of it yet.'
    : `This could not be loaded: ${reasonOf(code)}.`;
};

// Keeps the place of a picture until it is here, so that nothing jumps.
const Coming = ({ name, load }: { name: string; load: () => void }): ReactElement => {
  const element = useInSight<HTMLDivElement>(load);
  return (
    <div ref={element} className="pic coming small muted">
      Loading <bdi>{name}</bdi>
    </div>
  );
};

// A file of a message: a picture as a small view that opens in full, and any other by its name, with
// a way to save it. A picture is fetched when it comes in sight, and the others when they are saved.
export const FileView = ({ file, session, readFile }: Props): ReactElement => {
  const { id, name } = file;
  const { state, code, picture, load } = useFile(id, session, readFile);
  const isPicture = mayBePicture(file);
  const save = async (): Promise<void> => {
    const blob = await load();
    if (blob) saveFile(blob, name);
  };

  if (picture !== undefined) {
    return <PictureView {...{ name }} address={picture} save={() => void save()} />;
  }
  if (isPicture && (state === 'closed' || state === 'loading')) {
    return <Coming name={name} load={() => void load()} />;
  }
  const label = state === 'failed' ? 'Try again' : 'Save';
  return (
    <FileRow file={file} note={noteOf(state, code)} isBad={state === 'failed'}>
      <button
        type="button"
        className="btn"
        aria-label={`${label}: ${name}`}
        aria-disabled={state === 'loading'}
        onClick={() => {
          if (state !== 'loading') void (isPicture && state === 'failed' ? load() : save());
        }}
      >
        {state === 'failed' ? label : <Icon name="save" />}
      </button>
    </FileRow>
  );
};
