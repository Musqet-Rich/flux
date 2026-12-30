import type { Entry, QueueItem } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useId, useRef } from 'react';

import type { ChatActions } from '../chat/chat-actions.ts';
import { editStands } from '../chat/edit-stands.ts';
import type { Edit, Edits } from '../chat/edits.ts';
import { useFocusOnce } from '../hooks/useFocusOnce.ts';
import { EditButtons } from './EditButtons.tsx';
import { MessageField } from './MessageField.tsx';

export interface EditProps {
  edit: Edit;
  // Missing if it does not wait any more.
  item: QueueItem | undefined;
  entries: readonly Entry[];
  edits: Edits;
  actions: Pick<ChatActions, 'writeOn'>;
  // How the change stands that is on its way.
  asked: string | undefined;
  isTouch: boolean;
  // The operator has just begun, here and now.
  isNew: boolean;
  // The operator goes on in the message box.
  toBox: () => void;
}

const wordsOf = (state: Edit['state'], note: string, asked: string | undefined): string =>
  ({
    loading: 'Loading all of it.',
    cut: `All of it could not be loaded, so it can't be changed now.`,
    open: note,
    sent: asked ?? '',
    called_off: 'Your change is being withdrawn.',
  })[state];

// A message of the queue while it is being changed. What is typed stays, whatever becomes of the
// message meanwhile.
export const EditMessage = (props: EditProps): ReactElement => {
  const { edit, item, entries, edits, actions, asked, isTouch, isNew, toBox } = props;
  const { id, session, text, state } = edit;
  const { now, note } = editStands(edit, item, entries);
  const field = useRef<HTMLTextAreaElement>(null);
  const about = useId();
  const isOpen = state === 'open';
  useFocusOnce(field, isNew && isOpen);
  const save = (): void => {
    if (now !== undefined) edits.save(id, now);
  };
  const drop = (): void => {
    edits.drop(id);
  };
  const callOff = (): void => {
    edits.callOff(id);
  };
  const putInBox = (): void => {
    actions.writeOn(session, text);
    drop();
    toBox();
  };
  return (
    <div className="waits">
      <div className="edits">
        <MessageField
          {...{ text, isTouch, field, about }}
          label="Change the message"
          hint=""
          isStill={!isOpen}
          submit={save}
          change={(next) => {
            edits.write(id, next);
          }}
        />
      </div>
      <div className="acts">
        <output id={about} className="small muted">
          {wordsOf(state, note, asked)}
        </output>
        <EditButtons
          save={isOpen && now !== undefined ? save : undefined}
          putInBox={isOpen && now === undefined ? putInBox : undefined}
          callOff={state === 'sent' ? callOff : undefined}
          drop={state === 'sent' || state === 'called_off' ? undefined : drop}
        />
      </div>
    </div>
  );
};
