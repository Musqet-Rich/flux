import type { ReactElement } from 'react';
import { memo } from 'react';

import { CodeText } from './CodeText.tsx';

const Drawn = ({ text }: { text: string }): ReactElement => (
  <span>
    <CodeText text={text} />
  </span>
);
const Part = memo(Drawn);

// The text of a file, letter for letter, with a mark for each that cannot be seen. React puts it in as
// text, so nothing in it can become part of the page. A part that is there stays as it is when the next
// one comes.
export const FileLines = ({ texts }: { texts: readonly string[] }): ReactElement => (
  // Reached with the keys, as long lines may scroll.
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
  <section className="wide lines" aria-label="The text of the file" tabIndex={0}>
    <pre dir="auto">
      {texts.map((text, at) => (
        // The parts have no names, and none ever changes its place.
        // oxlint-disable-next-line react/no-array-index-key
        <Part key={at} text={text} />
      ))}
    </pre>
  </section>
);
