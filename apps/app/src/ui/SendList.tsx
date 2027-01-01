import type { ReactElement } from 'react';

import type { ChatActions } from '../chat/chat-actions.ts';
import type { Names } from '../chat/name-text.ts';
import type { Outbox, Send } from '../chat/outbox.ts';
import { useBringBack } from '../hooks/useBringBack.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ReplyChip } from './ReplyChip.tsx';
import type { WaitingFilesProps } from './WaitingFiles.tsx';
import { WaitingMessage } from './WaitingMessage.tsx';

interface Props extends Omit<WaitingFilesProps, 'files'> {
  parts: WaitingFilesProps['parts'] & Pick<AppParts, 'attached' | 'drafts' | 'sought'>;
  session: string;
  names: Names;
  out: Pick<Outbox, 'sends' | 'failures'>;
  actions: Pick<ChatActions, 'withdraw' | 'dismiss' | 'writeAgain'>;
  // The operator goes on in the message box.
  toBox: () => void;
}

const SendButtons = ({
  session,
  send,
  actions,
  again,
}: Pick<Props, 'session' | 'actions'> & { send: Send; again: () => void }): ReactElement => (
  <>
    {send.state === 'lost' ? (
      <>
        <button type="button" className="btn" onClick={again}>
          Edit and send again
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            // If it may have come, its box may still wait for them.
            actions.dismiss(send.id, send.mayHaveCome ? [] : send.files.map(({ id }) => id));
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
          actions.withdraw(
            session,
            send.id,
            send.files.map(({ id }) => id),
          );
        }}
      >
        Withdraw
      </button>
    ) : null}
  </>
);

type SentProps = Omit<Props, 'out'> & { send: Send };

const Sent = ({ send, session, names, actions, toBox, parts, box }: SentProps): ReactElement => {
  const { reply, text, files, note, state } = send;
  const { stays, attempt } = useBringBack(parts, session, reply);
  const again = (): void => {
    attempt(() => {
      const isBrought = actions.writeAgain(session, send);
      if (isBrought) toBox();
      return isBrought;
    });
  };
  const known = reply && (parts.drafts.asChosen(reply.entry) ?? reply);
  return (
    <WaitingMessage
      text={text}
      reply={known && <ReplyChip reply={known} {...{ names, parts }} />}
      files={{ files, parts, box }}
      note={stays === undefined ? note : `${note} ${stays}`}
      isBad={state === 'lost'}
    >
      <SendButtons {...{ session, send, actions, again }} />
    </WaitingMessage>
  );
};

// What was asked in this session and is not done. It is kept by the connection, so it is still here
// after another session was looked at.
export const SendList = ({ out, ...rest }: Props): ReactElement => (
  <>
    {out.sends.map((send) => (
      <Sent key={send.id} send={send} {...rest} />
    ))}
    {out.failures.map(({ id, text }) => (
      <div key={id} className="acts" data-row tabIndex={-1}>
        <output className="small bad">{text}</output>
        <button
          type="button"
          className="btn"
          onClick={() => {
            rest.actions.dismiss(id);
          }}
        >
          Dismiss
        </button>
      </div>
    ))}
  </>
);
