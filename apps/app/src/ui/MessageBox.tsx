import type { ReactElement } from 'react';
import { useRef } from 'react';

import { isSendKey } from '../chat/is-send-key.ts';
import type { Watchable } from '../connection/watched.ts';
import { useWatched } from '../hooks/useWatched.ts';
import { Icon } from './Icon.tsx';

interface Props {
  title: string;
  draft: Watchable<string>;
  isTouch: boolean;
  // Whether there was anything to send.
  send: (text: string) => boolean;
}

// Where the operator writes. It grows with the text, up to the height in `styles/chat.css`.
export const MessageBox = ({ title, draft, isTouch, send }: Props): ReactElement => {
  const text = useWatched(draft);
  const field = useRef<HTMLTextAreaElement>(null);

  const submit = (): void => {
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
      <div className="cbox">
        {/* Behind the field is its text once more, which gives it its height. */}
        <div className="field" data-text={`${text} `}>
          <textarea
            ref={field}
            rows={1}
            dir="auto"
            aria-label="Message"
            placeholder={`Message ${title}`}
            value={text}
            onChange={({ target }) => {
              draft.set(target.value);
            }}
            onKeyDown={(event) => {
              const { key, shiftKey, nativeEvent } = event;
              const { isComposing } = nativeEvent;
              if (!isSendKey({ key, shiftKey, isComposing }, isTouch)) return;
              event.preventDefault();
              submit();
            }}
          />
        </div>
        <button type="submit" className="btn pri" aria-label="Send">
          <Icon name="send" />
        </button>
      </div>
    </form>
  );
};
