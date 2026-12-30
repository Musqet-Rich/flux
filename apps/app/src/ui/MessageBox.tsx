import type { ReactElement, RefObject } from 'react';

import type { Watchable } from '../connection/watched.ts';
import { useDrop } from '../hooks/useDrop.ts';
import type { FilesFor } from '../hooks/useFiles.ts';
import { useFiles } from '../hooks/useFiles.ts';
import { useWatched } from '../hooks/useWatched.ts';
import { AttachButton } from './AttachButton.tsx';
import { AttachedList } from './AttachedList.tsx';
import { Icon } from './Icon.tsx';
import { MessageField } from './MessageField.tsx';

interface Props {
  // What the field says while it is empty.
  hint: string;
  draft: Watchable<string>;
  // Where its files are kept, and the box they go to.
  attach: FilesFor;
  isTouch: boolean;
  // The id of what has to be known before it is sent.
  about?: string | undefined;
  field: RefObject<HTMLTextAreaElement | null>;
  // In place of the arrow, on a screen that begins something. It stands below the text.
  action?: string | undefined;
  // What is written is on its way and cannot be changed.
  isStill?: boolean | undefined;
  // Whether there was anything to send.
  send: (text: string) => boolean;
}

// Where the operator writes. It grows with the text, up to the height in `styles/chat.css`.
export const MessageBox = (props: Props): ReactElement => {
  const { hint, draft, attach, isTouch, about, field, action, isStill = false, send } = props;
  const text = useWatched(draft);
  const files = useFiles(attach);

  const add = (more: readonly File[]): void => {
    if (!isStill) files.add(more);
  };
  const isOver = useDrop(add);
  const submit = (): void => {
    if (isStill || !files.isReady) return;
    if (send(text)) draft.set('');
    field.current?.focus();
  };

  return (
    <form
      className="comp"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className={`cbox${action === undefined ? '' : ' tall'}${isOver ? ' drop' : ''}`}>
        <AttachedList {...{ files, isStill }} />
        <MessageField
          {...{ hint, about, text, isStill, isTouch, field, submit }}
          change={draft.set}
          pasted={add}
        />
        <AttachButton files={files} isStill={isStill} />
        <button
          type="submit"
          className="btn pri"
          aria-label={action === undefined ? 'Send' : undefined}
          aria-describedby={about}
          aria-disabled={isStill || !files.isReady}
        >
          {action ?? <Icon name="send" />}
        </button>
      </div>
    </form>
  );
};
