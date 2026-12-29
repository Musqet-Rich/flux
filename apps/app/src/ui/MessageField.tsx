import type { ReactElement, RefObject } from 'react';

import { isSendKey } from '../chat/is-send-key.ts';

interface Props {
  // Said while it is empty.
  hint: string;
  text: string;
  isStill: boolean;
  isTouch: boolean;
  field: RefObject<HTMLTextAreaElement | null>;
  change: (text: string) => void;
  submit: () => void;
}

// The field of a message box. Behind it is its text once more, which gives it its height.
export const MessageField = (props: Props): ReactElement => {
  const { hint, text, isStill, isTouch, field, change, submit } = props;
  return (
    <div className="field" data-text={`${text} `}>
      <textarea
        ref={field}
        rows={1}
        dir="auto"
        aria-label="Message"
        placeholder={hint}
        readOnly={isStill}
        value={text}
        onChange={({ target }) => {
          change(target.value);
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
  );
};
