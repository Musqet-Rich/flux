import type { FoundPart } from '@flux/protocol';
import type { ReactElement } from 'react';

interface Props {
  text: string;
  // Where the words are in it, from first to last.
  found: readonly FoundPart[];
}

// A text with what was looked for marked in it.
export const Marked = ({ text, found }: Props): ReactElement => (
  <>
    {found.map(({ at, length }, index) => {
      const before = found[index - 1];
      return (
        <span key={at}>
          {text.slice(before === undefined ? 0 : before.at + before.length, at)}
          <mark>{text.slice(at, at + length)}</mark>
        </span>
      );
    })}
    {text.slice(found.reduce((end, { at, length }) => Math.max(end, at + length), 0))}
  </>
);
