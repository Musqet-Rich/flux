import type { QueueItem } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useState } from 'react';

import type { QueueRow } from '../chat/queue-rows.ts';
import { queueRows } from '../chat/queue-rows.ts';
import type { ChatView } from '../hooks/useChat.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { EditMessage } from './EditMessage.tsx';
import { ItemGuard } from './ItemGuard.tsx';
import { QueuedMessage } from './QueuedMessage.tsx';
import type { WaitingFilesProps } from './WaitingFiles.tsx';

interface Props {
  parts: Pick<AppParts, 'actions' | 'attached' | 'drafts' | 'edits' | 'isTouch' | 'sought'> &
    WaitingFilesProps['parts'];
  session: string;
  // The box that is to have the files of its messages.
  box: string;
  shown: Pick<ChatView, 'view' | 'out' | 'late' | 'names'>;
  // The operator goes on in the message box.
  toBox: () => void;
}

interface RowProps extends Props {
  row: QueueRow;
  // The operator has just begun to change it.
  isNew: boolean;
  begin: (item: QueueItem) => void;
}

const Row = (props: RowProps): ReactElement => {
  const { parts, session, box, shown, toBox, row, isNew, begin } = props;
  const { actions, edits } = parts;
  const { view, out, late, names } = shown;
  const isTouch = useWatched(parts.isTouch);
  const { id, item, edit } = row;
  return (
    <ItemGuard
      of={edit ?? item}
      instead={<p className="fact muted">This message cannot be shown.</p>}
    >
      {edit === undefined ? null : (
        <EditMessage
          {...{ edit, item, edits, parts, names, isTouch, toBox, isNew }}
          entries={view.entries}
          asked={out.asked(id)}
        />
      )}
      {edit !== undefined || item === undefined ? null : (
        <QueuedMessage
          {...{ session, item, names, out, late, actions, parts, box }}
          edit={() => {
            begin(item);
          }}
        />
      )}
    </ItemGuard>
  );
};

// Goes along with whatever is next and waits for nothing.
const isToKnow = ({ item }: QueueRow): boolean => item?.onlyToKnow === true;

// The messages that wait or are held, in the order the box will run them, and any that is being
// changed. Those that are only to be known stand apart. The row gets the focus when a button in it goes,
// see `RowFocus`.
export const QueueList = (props: Props): ReactElement => {
  const { parts, session, shown } = props;
  const { queue, entries, state } = shown.view;
  const all = useWatched(parts.edits);
  const [begun, setBegun] = useState<string>();
  // Before the queue is here, a change would seem to be to a message that is gone. One that was here
  // stays when it could not be brought up to date.
  const isHere = state === 'ready' || state === 'catching_up' || entries.length + queue.length > 0;
  const rows = queueRows(queue, isHere ? all : [], session);
  const lists = [
    { name: 'Messages that wait', of: rows.filter((row) => !isToKnow(row)) },
    { name: 'Only to be known', of: rows.filter((row) => isToKnow(row)) },
  ];
  return (
    <>
      {lists
        .filter(({ of }) => of.length > 0)
        .map(({ name, of }) => (
          <ul key={name} className="queue" aria-label={name}>
            {of.map((row) => (
              <li key={row.id} data-row tabIndex={-1}>
                <Row
                  {...props}
                  row={row}
                  isNew={begun === row.id}
                  begin={(item) => {
                    setBegun(row.id);
                    parts.edits.begin(session, item);
                  }}
                />
              </li>
            ))}
          </ul>
        ))}
    </>
  );
};
