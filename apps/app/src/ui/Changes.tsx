import type { ReactElement } from 'react';
import { useCallback } from 'react';

import { useOpenFile } from '../hooks/useOpenFile.ts';
import { useReading } from '../hooks/useReading.ts';
import { useWatched } from '../hooks/useWatched.ts';
import { ChangedFiles } from './ChangedFiles.tsx';
import { ChangedSince } from './ChangedSince.tsx';
import type { TabProps } from './DetailsTabs.tsx';
import { FileChange } from './FileChange.tsx';
import { ReadingState } from './ReadingState.tsx';

// What the session has changed in its files, and the lines of one of them: in the place of the list,
// or beside it where there is room. It is read again when a turn begins or ends, and when its box
// wakes, but not for each file that the agent writes.
export const Changes = ({ parts, found }: TabProps): ReactElement => {
  const { connection } = parts;
  const { session, owner, state } = found.row;
  const { boxes } = useWatched(connection.boxes);
  const isAwake = boxes.find(({ box }) => box === owner)?.awake;
  const when = JSON.stringify([state?.turn?.id, state?.turn?.ended, isAwake]);
  const ask = useCallback(
    () => connection.ask('diff.list', { session }, session),
    [connection, session],
  );
  const reading = useReading(ask, { when, isHeld: false });
  const file = useOpenFile(parts, { session, tab: 'changes' });
  const files = reading.said?.files ?? [];
  const shown = file.now ?? (file.isWide ? (file.last ?? files[0]) : undefined);
  const lines =
    shown === undefined ? null : (
      <FileChange
        key={shown.path}
        {...{ parts, session, when }}
        file={shown}
        back={file.isWide ? undefined : file.close}
      />
    );
  if (lines !== null && !file.isWide) return lines;
  return (
    <div className={file.isWide ? 'two' : 'stack'}>
      <div className="stack">
        <ReadingState {...{ connection, reading }}>
          {reading.said === undefined ? null : <ChangedSince branch={reading.said.since} />}
        </ReadingState>
        {reading.said === undefined ? null : (
          <ChangedFiles
            list={reading.said}
            shown={file.isWide ? shown?.path : undefined}
            last={file.last?.path}
            open={file.open}
          />
        )}
      </div>
      {lines}
    </div>
  );
};
