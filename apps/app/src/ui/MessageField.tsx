import type { ReactElement, RefObject } from 'react';

import { isOtherKey } from '../chat/is-other-key.ts';
import { isSendKey } from '../chat/is-send-key.ts';

interface Props {
  label?: string;
  // Said while it is empty.
  hint: string;
  // The id of what has to be known before it is sent.
  about: string | undefined;
  text: string;
  isStill: boolean;
  isTouch: boolean;
  field: RefObject<HTMLTextAreaElement | null>;
  change: (text: string) => void;
  submit: () => void;
  // Files that are pasted into it, if it takes any.
  pasted?: ((files: readonly File[]) => void) | undefined;
  // Sends it the other way, if there is one.
  submitOther?: (() => void) | undefined;
}

// The field of a message box. Behind it is its text once more, which gives it its height.
export const MessageField = (props: Props): ReactElement => {
  const { label = 'Message', hint, about, text, isStill, isTouch, field } = props;
  const { change, submit, submitOther, pasted } = props;
  return (
    <div className="field" data-text={`${text} `}>
      <textarea
        ref={field}
        rows={1}
        dir="auto"
        aria-label={label}
        aria-describedby={about}
        placeholder={hint}
        readOnly={isStill}
        value={text}
        onChange={({ target }) => {
          change(target.value);
        }}
        onPaste={(event) => {
          const { files, types } = event.clipboardData;
          // A table or a text is often copied with a picture of itself. The words are meant then.
          if (pasted === undefined || files.length === 0 || types.includes('text/plain')) return;
          event.preventDefault();
          pasted([...files]);
        }}
        onKeyDown={(event) => {
          const { key, shiftKey, nativeEvent } = event;
          const { isComposing } = nativeEvent;
          if (submitOther !== undefined && isOtherKey(nativeEvent)) {
            event.preventDefault();
            submitOther();
            return;
          }
          if (!isSendKey({ key, shiftKey, isComposing }, isTouch)) return;
          event.preventDefault();
          submit();
        }}
      />
    </div>
  );
};
