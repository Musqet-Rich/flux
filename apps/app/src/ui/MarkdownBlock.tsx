import type { ReactElement } from 'react';

import type { Block } from '../chat/markdown-tree.ts';
import { CodeBlock } from './CodeBlock.tsx';
import { Formula } from './Formula.tsx';
import { InlineText } from './InlineText.tsx';
import { MarkdownTable } from './MarkdownTable.tsx';

const Blocks = ({ of }: { of: readonly Block[] }): ReactElement => (
  <>
    {of.map((block, at) => (
      // The parts of a text have no names, and only the last one ever changes.
      // oxlint-disable-next-line react/no-array-index-key
      <MarkdownBlock key={at} block={block} />
    ))}
  </>
);

type ListProps = Omit<Extract<Block, { kind: 'list' }>, 'kind'>;

const List = ({ start, numbers, items }: ListProps): ReactElement => {
  const inside = items.map((item, at) => (
    // oxlint-disable-next-line react/no-array-index-key
    <li key={at} value={numbers?.[at]}>
      <Blocks of={item} />
    </li>
  ));
  if (start === undefined) return <ul>{inside}</ul>;
  // Room for the longest number.
  const digits = String(Math.max(...(numbers ?? [start + items.length - 1]))).length;
  const room = `${String(digits + 1.5)}ch`;
  return (
    <ol start={start} style={{ paddingInlineStart: room, '--marker': room }}>
      {inside}
    </ol>
  );
};

// One block of a formatted message, drawn with elements of our own.
export const MarkdownBlock = ({ block }: { block: Block }): ReactElement => {
  switch (block.kind) {
    case 'words':
      return (
        <p className="words" dir="auto">
          <InlineText of={block.inside} />
        </p>
      );
    case 'heading': {
      // The page has the first two levels.
      const Tag = (['h3', 'h4', 'h5'] as const)[block.depth - 1] ?? 'h6';
      return (
        <Tag className="words" dir="auto">
          <InlineText of={block.inside} />
        </Tag>
      );
    }
    case 'code':
      return <CodeBlock language={block.language} text={block.text} />;
    case 'maths':
      return <Formula tex={block.tex} raw={block.raw} isBlock />;
    case 'list':
      return <List start={block.start} numbers={block.numbers} items={block.items} />;
    case 'table':
      return <MarkdownTable head={block.head} rows={block.rows} />;
    case 'quote':
      return (
        <blockquote>
          <Blocks of={block.inside} />
        </blockquote>
      );
    case 'divider':
      return <hr />;
    default:
      return block satisfies never;
  }
};
