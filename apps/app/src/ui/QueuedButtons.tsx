import type { QueueItem } from '@flux/protocol';
import type { ReactElement } from 'react';

import type { ChatActions } from '../chat/chat-actions.ts';
import { Icon } from './Icon.tsx';

export interface QueuedButtonsProps {
  session: string;
  item: QueueItem;
  actions: Pick<ChatActions, 'sendNow' | 'remove'>;
  edit: () => void;
}

const Button = ({ name, press }: { name: string; press: () => void }): ReactElement => (
  <button type="button" className="btn" onClick={press}>
    {name}
  </button>
);

// What can be done about a message until the agent has it.
export const QueuedButtons = (props: QueuedButtonsProps): ReactElement => {
  const { session, item, actions, edit } = props;
  const { id, mode, status, message, onlyToKnow } = item;
  const isToKnow = onlyToKnow === true;
  return (
    <>
      {isToKnow || (mode === 'steer' && status === 'waiting') ? null : (
        <Button
          name="Send now"
          press={() => {
            actions.sendNow(session, id);
          }}
        />
      )}
      {message && !isToKnow ? (
        <button type="button" className="btn" aria-label="Edit" onClick={edit}>
          <Icon name="edit" />
        </button>
      ) : null}
      <Button
        name="Remove"
        press={() => {
          actions.remove(
            session,
            id,
            (message?.attachments ?? []).map((one) => one.id),
          );
        }}
      />
    </>
  );
};
