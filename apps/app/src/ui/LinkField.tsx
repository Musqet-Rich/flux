import type { ReactElement } from 'react';
import { useId, useRef, useState } from 'react';

// Takes a pairing link where none can be opened, as in an app on the home screen of an iPhone.
// `take` says whether it is one. What was typed is in the field alone, and only until then.
export const LinkField = ({ take }: { take: (text: string) => boolean }): ReactElement => {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [isRefused, setIsRefused] = useState(false);
  return (
    <form
      className="by-link"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        const { current } = field;
        if (current === null) return;
        const text = current.value;
        current.value = '';
        setIsRefused(!take(text));
      }}
    >
      <label htmlFor={id}>Pairing link</label>
      <div>
        <input
          ref={field}
          id={id}
          type="text"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={`${id}-why`}
          aria-invalid={isRefused}
        />
        <button type="submit" className="btn">
          Pair
        </button>
      </div>
      <output id={`${id}-why`} className="small">
        {isRefused ? 'That is not a whole pairing link for this address.' : ''}
      </output>
    </form>
  );
};
