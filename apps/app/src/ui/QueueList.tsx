import type { QueueItem } from '@flux/protocol';
import type { ReactElement } from 'react';

import type { ChatActions } from '../chat/chat-actions.ts';
import type { Outbox } from '../chat/outbox.ts';
import { ItemGuard } from './ItemGuard.tsx';
import { WaitingMessage } from './WaitingMessage.tsx';

interface Props {
  session: string;
  queue: readonly QueueItem[];
  out: Pick<Outbox, 'isAsked'>;
  actions: Pick<ChatActions, 'sendNow' | 'remove'>;
}

const textOf = ({ message }: QueueItem): string => {
  const names = (message?.attachments ?? []).map(({ name }) => name);
  const files = names.length === 0 ? [] : [`Attached: ${names.join(', ')}`];
  return [message?.text ?? '', ...files].filter((one) => one !== '').join('\n');
};

const noteOf = ({ status, mode, from }: QueueItem): string => {
  const who = from === 'operator' ? '' : ` From ${from === 'flux' ? 'Flux' : 'another session'}.`;
  if (status === 'held') return `Held until you write or send it.${who}`;
  return `${mode === 'steer' ? 'Read as soon as it can be.' : 'Waits for its turn.'}${who}`;
};

// The messages that wait or are held, in the order the box will run them.
export const QueueList = ({ session, queue, out, actions }: Props): ReactElement => (
  <ul className="queue" aria-label="Messages that wait">
    {queue.map((item) => (
      <li key={item.id}>
        <ItemGuard of={item} instead={<p className="fact muted">This message cannot be shown.</p>}>
          <WaitingMessage text={textOf(item)} note={noteOf(item)}>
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
                    actions.remove(session, item.id);
                  }}
                >
                  Remove
                </button>
              </>
            )}
          </WaitingMessage>
        </ItemGuard>
      </li>
    ))}
  </ul>
);
