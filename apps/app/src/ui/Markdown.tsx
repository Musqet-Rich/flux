import type { ReactElement } from 'react';
import { memo } from 'react';

import type { MarkdownPart, Writer } from '../chat/markdown-tree.ts';
import { readLimits } from '../chat/read-limits.ts';
import { readMarkdown } from '../chat/read-markdown.ts';
import { withoutHalf } from '../chat/without-half.ts';
import { MarkdownBlock } from './MarkdownBlock.tsx';
import { PlainText } from './PlainText.tsx';

const One = ({ part }: { part: MarkdownPart }): ReactElement => (
  <MarkdownBlock block={part.block} />
);
// While a text is written only its end changes, so the rest is left alone.
const Part = memo(
  One,
  (before, after) => before.part.mark === after.part.mark && before.part.links === after.part.links,
);

const Drawn = ({
  text,
  isWriting = false,
  by = 'agent',
}: {
  text: string;
  // It may end in the middle of something.
  isWriting?: boolean;
  by?: Writer;
}): ReactElement => {
  const parts = isWriting
    ? readMarkdown(withoutHalf(text), readLimits('writing'))
    : readMarkdown(text, readLimits('whole'), by);
  return parts === undefined ? (
    <PlainText text={text} />
  ) : (
    <>
      {parts.map((part, at) => (
        // oxlint-disable-next-line react/no-array-index-key
        <Part key={at} part={part} />
      ))}
    </>
  );
};

// What an agent or a person wrote, formatted. Read once for as long as the text is the same.
export const Markdown = memo(Drawn);
