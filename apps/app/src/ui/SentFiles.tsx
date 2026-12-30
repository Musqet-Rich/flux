import type { ReactElement } from 'react';
import { useCallback } from 'react';

import { sizeText } from '../files/size-text.ts';
import type { OpenInPanel } from '../hooks/useOpenFile.ts';
import { useReading } from '../hooks/useReading.ts';
import type { AppParts } from '../page/app-parts.ts';
import { FileItem } from './FileItem.tsx';
import { ReadingState } from './ReadingState.tsx';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  session: string;
  // Another one if there may be more of them.
  when: string;
  // The id of the one that is shown beside them.
  shown: string | undefined;
  open: OpenInPanel['open'];
}

// What the agent of a session has given the person, the newest first. The box that the app is connected
// to knows it, also while that of the session is asleep.
export const SentFiles = ({ parts, session, when, shown, open }: Props): ReactElement => {
  const { connection } = parts;
  const ask = useCallback(() => connection.ask('files.sent', { session }), [connection, session]);
  const reading = useReading(ask, { when, isHeld: false });
  const files = reading.said?.files;
  return (
    <section>
      <h3>Sent to you</h3>
      {files === undefined || reading.why !== undefined ? (
        <ReadingState {...{ connection, reading }} />
      ) : null}
      {files?.length === 0 ? (
        <p className="muted">Nothing yet. What the agent makes for you lands here.</p>
      ) : null}
      <ul className="lis">
        {(files ?? []).map(({ id, name, size, note, box, path, version }) => (
          <FileItem
            key={id}
            {...{ id, name, note }}
            about={sizeText(size)}
            isShown={id === shown}
            open={() => {
              const isThere = box !== undefined && path !== undefined;
              const shared = isThere ? { box, path, version } : undefined;
              open({ path: name, id, note, shared, size });
            }}
          />
        ))}
      </ul>
    </section>
  );
};
