import type { ReactElement } from 'react';
import { useId, useRef, useState } from 'react';

// Takes a pairing link where none can be opened, as in an app on the home screen of an iPhone.
// `take` says whether it is one. What was typed is in the field alone, and only until then.
export const LinkField = ({ take }: { take: (text: string) => boolean }): ReactElement => {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  // How many links in a row were none.
  const [refusals, setRefusals] = useState(0);
  const isRefused = refusals > 0;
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
        setRefusals(take(text) ? 0 : refusals + 1);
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
        {/* New each time, or a second one in a row would not be read out: the words are the same. */}
        {isRefused ? (
          <span key={refusals}>That is not a whole pairing link for this address.</span>
        ) : null}
      </output>
    </form>
  );
};
