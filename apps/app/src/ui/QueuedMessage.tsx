import type { QueueItem } from '@flux/protocol';
import type { ReactElement } from 'react';

import type { ChatActions } from '../chat/chat-actions.ts';
import { commandFacts } from '../chat/command-facts.ts';
import type { Names } from '../chat/name-text.ts';
import type { Outbox } from '../chat/outbox.ts';
import { queuedNote } from '../chat/queued-note.ts';
import type { ReplyChipProps } from './ReplyChip.tsx';
import { ReplyChip } from './ReplyChip.tsx';
import type { WaitingFilesProps } from './WaitingFiles.tsx';
import { WaitingMessage } from './WaitingMessage.tsx';

export interface QueuedProps extends Omit<WaitingFilesProps, 'files'> {
  parts: WaitingFilesProps['parts'] & ReplyChipProps['parts'];
  session: string;
  item: QueueItem;
  names: Names;
  out: Pick<Outbox, 'asked'>;
  // The ids of messages that could not be withdrawn in time.
  late: ReadonlySet<string>;
  actions: Pick<ChatActions, 'sendNow' | 'remove'>;
  edit: () => void;
}

const Button = ({ name, press }: { name: string; press: () => void }): ReactElement => (
  <button type="button" className="btn" onClick={press}>
    {name}
  </button>
);

// A message that waits or is held, and what can be done about it until the agent has it.
export const QueuedMessage = (props: QueuedProps): ReactElement => {
  const { session, item, names, out, late, actions, edit, parts, box } = props;
  const { id, mode, status, message, onlyToKnow } = item;
  const isToKnow = onlyToKnow === true;
  const asked = out.asked(id);
  const files = message?.attachments ?? [];
  const reply = message?.reply;
  const notes = [late.has(id) ? commandFacts.tooLate : undefined, queuedNote(item, names), asked];
  return (
    <WaitingMessage
      text={message?.text ?? ''}
      reply={reply && <ReplyChip {...{ reply, names, parts }} />}
      files={{ files, parts, box }}
      isOperators={item.from === 'operator'}
      note={notes.filter((part) => part !== undefined).join(' ')}
    >
      {asked === undefined ? (
        <>
          {isToKnow || (mode === 'steer' && status === 'waiting') ? null : (
            <Button
              name="Send now"
              press={() => {
                actions.sendNow(session, id);
              }}
            />
          )}
          {message && !isToKnow ? <Button name="Edit" press={edit} /> : null}
          <Button
            name="Remove"
            press={() => {
              actions.remove(
                session,
                id,
                files.map((one) => one.id),
              );
            }}
          />
        </>
      ) : null}
    </WaitingMessage>
  );
};
