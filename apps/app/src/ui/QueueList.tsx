import type { QueueItem } from '@flux/protocol';
import type { ReactElement } from 'react';

import type { ChatActions } from '../chat/chat-actions.ts';
import { commandFacts } from '../chat/command-facts.ts';
import type { Outbox } from '../chat/outbox.ts';
import { ItemGuard } from './ItemGuard.tsx';
import type { WaitingFilesProps } from './WaitingFiles.tsx';
import { WaitingMessage } from './WaitingMessage.tsx';

interface OneProps extends Omit<WaitingFilesProps, 'files'> {
  session: string;
  item: QueueItem;
  out: Pick<Outbox, 'isAsked'>;
  // The ids of messages that could not be withdrawn in time.
  late: ReadonlySet<string>;
  actions: Pick<ChatActions, 'sendNow' | 'remove'>;
}

interface Props extends Omit<OneProps, 'item'> {
  queue: readonly QueueItem[];
}

const noteOf = ({ status, mode, from }: QueueItem): string => {
  const who = from === 'operator' ? '' : ` From ${from === 'flux' ? 'Flux' : 'another session'}.`;
  if (status === 'held') return `Held until you write or send it.${who}`;
  return `${mode === 'steer' ? 'Read as soon as it can be.' : 'Waits for its turn.'}${who}`;
};

const Waiting = ({ session, item, out, late, actions, parts, box }: OneProps): ReactElement => (
  <WaitingMessage
    text={item.message?.text ?? ''}
    files={{ files: item.message?.attachments ?? [], parts, box }}
    note={late.has(item.id) ? `${commandFacts.tooLate} ${noteOf(item)}` : noteOf(item)}
  >
    {out.isAsked(item.id) ? null : (
      <>
        {item.mode === 'steer' && item.status === 'waiting' ? null : (
          <button
            type="button"
            className="btn"
            onClick={() => {
              actions.sendNow(session, item.id);
            }}
          >
            Send now
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => {
            const files = item.message?.attachments ?? [];
            actions.remove(
              session,
              item.id,
              files.map(({ id }) => id),
            );
          }}
        >
          Remove
        </button>
      </>
    )}
  </WaitingMessage>
);

// The messages that wait or are held, in the order the box will run them.
export const QueueList = ({ queue, ...rest }: Props): ReactElement => (
  <ul className="queue" aria-label="Messages that wait">
    {queue.map((item) => (
      <li key={item.id}>
        <ItemGuard of={item} instead={<p className="fact muted">This message cannot be shown.</p>}>
          <Waiting item={item} {...rest} />
        </ItemGuard>
      </li>
    ))}
  </ul>
);
