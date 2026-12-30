import type { ReactElement } from 'react';

interface Props {
  label: string;
  hint: string;
  text: string;
  isWrong: boolean;
  isStill: boolean;
  // The id of what is said about it.
  about: string;
  change: (text: string) => void;
}

// A line for a path, an address or a name, which a browser must not mend or keep.
export const PathField = (props: Props): ReactElement => {
  const { label, hint, text, isWrong, isStill, about, change } = props;
  return (
    <label>
      {label}
      <input
        type="text"
        value={text}
        readOnly={isStill}
        placeholder={hint}
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={isWrong}
        aria-describedby={about}
        onChange={({ target }) => {
          change(target.value);
        }}
      />
    </label>
  );
};
