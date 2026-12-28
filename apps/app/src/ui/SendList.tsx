import type { ReactElement } from 'react';

import type { ChatActions } from '../chat/chat-actions.ts';
import type { Outbox, Send } from '../chat/outbox.ts';
import { WaitingMessage } from './WaitingMessage.tsx';

interface Props {
  session: string;
  out: Pick<Outbox, 'sends' | 'failures'>;
  actions: Pick<ChatActions, 'withdraw' | 'dismiss' | 'writeAgain'>;
  // The operator goes on in the message box.
  toBox: () => void;
}

const SendButtons = ({
  session,
  send,
  actions,
  toBox,
}: Omit<Props, 'out'> & { send: Send }): ReactElement => (
  <>
    {send.state === 'lost' ? (
      <>
        <button
          type="button"
          className="btn"
          onClick={() => {
            actions.writeAgain(session, send);
            toBox();
          }}
        >
          Edit and send again
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            actions.dismiss(send.id);
          }}
        >
          Dismiss
        </button>
      </>
    ) : null}
    {send.canWithdraw ? (
      <button
        type="button"
        className="btn late"
        onClick={() => {
          actions.withdraw(session, send.id);
        }}
      >
        Withdraw
      </button>
    ) : null}
  </>
);

// What was asked in this session and is not done. It is kept by the connection, so it is still here
// after another session was looked at.
export const SendList = ({ session, out, actions, toBox }: Props): ReactElement => (
  <>
    {out.sends.map((send) => (
      <WaitingMessage key={send.id} text={send.text} note={send.note} isBad={send.state === 'lost'}>
        <SendButtons {...{ session, send, actions, toBox }} />
      </WaitingMessage>
    ))}
    {out.failures.map(({ id, text }) => (
      <div key={id} className="acts" data-row tabIndex={-1}>
        <output className="small bad">{text}</output>
        <button
          type="button"
          className="btn"
          onClick={() => {
            actions.dismiss(id);
          }}
        >
          Dismiss
        </button>
      </div>
    ))}
  </>
);
