import type { ReactElement, ReactNode, RefObject } from 'react';

import type { WrittenParts } from '../hooks/useMessageBox.ts';
import { useMessageBox } from '../hooks/useMessageBox.ts';
import { AttachButton } from './AttachButton.tsx';
import { AttachedList } from './AttachedList.tsx';
import { Icon } from './Icon.tsx';
import { MessageField } from './MessageField.tsx';
import { SendWay } from './SendWay.tsx';

interface Props extends Pick<WrittenParts, 'draft' | 'attach' | 'send'> {
  // What the field says while it is empty.
  hint: string;
  isTouch: boolean;
  // The id of what has to be known before it is sent.
  about?: string | undefined;
  field: RefObject<HTMLTextAreaElement | null>;
  // Above the text, in the box.
  above?: ReactNode;
  // In place of the arrow, on a screen that begins something. It stands below the text.
  action?: string | undefined;
  isStill?: boolean | undefined;
  // Why nothing can be sent yet, in a few words beside the button. `about` says it in full.
  waitsFor?: string | undefined;
  // What Send comes to, if there is anything to say of it.
  ways?: WrittenParts['ways'];
}

// Where the operator writes. It grows with the text, up to the height in `styles/chat.css`.
export const MessageBox = (props: Props): ReactElement => {
  const { hint, draft, attach, isTouch, about, field, action, send, ways } = props;
  const { isStill = false, waitsFor, above } = props;
  const toField = (): void => {
    field.current?.focus();
  };
  const isWaiting = waitsFor !== undefined;
  const written = useMessageBox({ draft, attach, isStill, isWaiting, send, ways, toField });
  const { text, files, add, isOver, isOff, submit, submitOther, says, isLong, hears } = written;
  const told = [about, ways && says].filter((id) => id !== undefined).join(' ') || undefined;

  return (
    <form
      className="comp"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {ways === undefined ? null : (
        <SendWay {...{ ways, isLong, submitOther }} isStill={isOff} id={says} />
      )}
      <div className={`cbox${action === undefined ? '' : ' tall'}${isOver ? ' drop' : ''}`}>
        {above}
        <AttachedList {...{ files, isStill }} />
        <MessageField
          {...{ hint, text, isStill, isTouch, field, submit, submitOther }}
          about={told}
          change={draft.set}
          pasted={add}
        />
        <AttachButton files={files} isStill={isStill} />
        <span className="until small muted" aria-hidden="true">
          {waitsFor}
        </span>
        <button
          type="submit"
          className={submitOther === undefined ? 'btn pri' : 'btn pri holds'}
          aria-label={action === undefined ? 'Send' : undefined}
          aria-describedby={told}
          aria-disabled={isOff}
          {...hears}
        >
          {action ?? <Icon name="send" />}
        </button>
      </div>
    </form>
  );
};
