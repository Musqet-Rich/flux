import type { ReactElement } from 'react';
import { useState } from 'react';

import { queueRows } from '../chat/queue-rows.ts';
import type { ChatView } from '../hooks/useChat.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { EditMessage } from './EditMessage.tsx';
import { ItemGuard } from './ItemGuard.tsx';
import { QueuedMessage } from './QueuedMessage.tsx';
import type { WaitingFilesProps } from './WaitingFiles.tsx';

interface Props {
  parts: Pick<AppParts, 'actions' | 'edits' | 'isTouch'> & WaitingFilesProps['parts'];
  session: string;
  // The box that is to have the files of its messages.
  box: string;
  shown: Pick<ChatView, 'view' | 'out' | 'late'>;
  // The operator goes on in the message box.
  toBox: () => void;
}

// The messages that wait or are held, in the order the box will run them, and any that is being
// changed. The row gets the focus when a button in it goes, see `RowFocus`.
export const QueueList = ({ parts, session, box, shown, toBox }: Props): ReactElement | null => {
  const { actions, edits } = parts;
  const { view, out, late } = shown;
  const { queue, entries, state } = view;
  const all = useWatched(edits);
  const isTouch = useWatched(parts.isTouch);
  const [begun, setBegun] = useState<string>();
  // Before the queue is here, a change would seem to be to a message that is gone. One that was here
  // stays when it could not be brought up to date.
  const isHere = state === 'ready' || state === 'catching_up' || entries.length + queue.length > 0;
  const rows = queueRows(queue, isHere ? all : [], session);
  if (rows.length === 0) return null;
  return (
    <ul className="queue" aria-label="Messages that wait">
      {rows.map(({ id, item, edit }) => (
        <li key={id} data-row tabIndex={-1}>
          <ItemGuard
            of={edit ?? item}
            instead={<p className="fact muted">This message cannot be shown.</p>}
          >
            {edit === undefined ? null : (
              <EditMessage
                {...{ edit, item, entries, edits, actions, isTouch, toBox }}
                asked={out.asked(id)}
                isNew={begun === id}
              />
            )}
            {edit !== undefined || item === undefined ? null : (
              <QueuedMessage
                {...{ session, item, out, late, actions, parts, box }}
                edit={() => {
                  setBegun(id);
                  edits.begin(session, item);
                }}
              />
            )}
          </ItemGuard>
        </li>
      ))}
    </ul>
  );
};
