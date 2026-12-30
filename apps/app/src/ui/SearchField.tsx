import type { ReactElement } from 'react';

import { Icon } from './Icon.tsx';

interface Props {
  typed: string;
  type: (text: string) => void;
  // Opens the first that was found.
  enter: () => void;
  close: () => void;
}

// Far more than the words that are looked for.
const longest = 500;

export const SearchField = ({ typed, type, enter, close }: Props): ReactElement => (
  <header className="bar">
    <input
      type="text"
      aria-label="Search sessions, messages and settings"
      placeholder="Sessions, messages, settings"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="go"
      maxLength={longest}
      dir="auto"
      value={typed}
      onChange={(event) => {
        type(event.target.value);
      }}
      onKeyDown={({ key, nativeEvent }) => {
        // Else Enter is for the word that is being written.
        if (key === 'Enter' && !nativeEvent.isComposing) enter();
      }}
    />
    <button type="button" className="ico" aria-label="Close search" onClick={close}>
      <Icon name="cross" />
    </button>
  </header>
);
