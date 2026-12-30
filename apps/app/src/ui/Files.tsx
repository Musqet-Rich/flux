import type { ReactElement } from 'react';
import { useRef } from 'react';

import { folderName } from '../details/folder-name.ts';
import { useOpenFile } from '../hooks/useOpenFile.ts';
import { useRowFocus } from '../hooks/useRowFocus.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { TabProps } from './DetailsTabs.tsx';
import { FileShown } from './FileShown.tsx';
import { FolderFiles } from './FolderFiles.tsx';
import { SentFiles } from './SentFiles.tsx';
import { SharedFiles } from './SharedFiles.tsx';

// What the agent gave the person, and what is in the folder of the session. One of them opens in the
// place of the lists, or beside them where there is room. The lists stay as they are behind it.
export const Files = ({ parts, found }: TabProps): ReactElement => {
  const { connection, chat } = parts;
  const { session, owner, state } = found.row;
  const { boxes } = useWatched(connection.boxes);
  const isAwake = boxes.find(({ box }) => box === owner)?.awake;
  const when = JSON.stringify([state?.turn?.id, state?.turn?.ended, isAwake]);
  const entries = useWatched(chat)?.view.entries ?? [];
  const sent = entries.filter(({ kind }) => kind === 'msg.file').length;
  const { now, last, row, open, close, isWide } = useOpenFile(parts, { session, tab: 'files' });
  const shown = now ?? (isWide ? last : undefined);
  const isAlone = shown !== undefined && !isWide;
  const lists = useRef<HTMLDivElement>(null);
  // Back from a file, the focus is where it was before.
  useRowFocus(lists, { path: row, isReady: !isAlone, orFirst: false });
  const which = { parts, session, open, shown: isWide ? row : undefined };
  return (
    <div className={isWide ? 'two' : 'stack'}>
      <div className="stack" ref={lists} hidden={isAlone}>
        <SentFiles {...which} when={`${when} ${String(sent)}`} />
        <SharedFiles
          key={`shared ${session}`}
          {...which}
          box={owner}
          when={`${when} ${String(sent)}`}
        />
        <FolderFiles key={session} {...which} {...{ when }} name={folderName(found.row)} />
      </div>
      {shown === undefined ? null : (
        <FileShown
          key={row}
          {...{ parts, session, when }}
          file={shown}
          back={isWide ? undefined : close}
        />
      )}
    </div>
  );
};
