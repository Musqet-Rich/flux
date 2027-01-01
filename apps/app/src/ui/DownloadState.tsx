import type { ReactElement } from 'react';

import { filesText } from '../details/files-text.ts';
import { downloadText } from '../files/download-text.ts';
import type { Download } from '../files/downloads.ts';
import { Icon } from './Icon.tsx';

interface Props {
  name: string;
  now: Download | undefined;
  // The version that was given to the person, if it was.
  given: string | undefined;
  // Whether a box can be reached.
  isUp: boolean;
  // Missing if there is nothing to stop.
  stop: (() => void) | undefined;
}

// How far a download is. Only what changes seldom is said to a screen reader by itself.
export const DownloadState = ({ name, now, given, isUp, stop }: Props): ReactElement => {
  const isChanged = given !== undefined && now?.version !== undefined && now.version !== given;
  return (
    <div className="way-here small muted">
      <output className="grow">
        {now === undefined ? '' : downloadText.standing(now, isUp)}
        {isChanged ? ` ${filesText.changed}` : ''}
      </output>
      {now?.state === 'going' || now?.state === 'waits' ? (
        <span className="how-far">
          <progress
            aria-label={`Download of ${name}`}
            max={Math.max(1, now.size)}
            value={now.has}
          />
          {downloadText.howMuch(now)}
        </span>
      ) : null}
      {stop === undefined ? null : (
        <button type="button" className="ico" aria-label={`Cancel ${name}`} onClick={stop}>
          <Icon name="cross" />
        </button>
      )}
    </div>
  );
};
