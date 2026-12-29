import type { ReactElement } from 'react';

import type { Block, Cell } from '../chat/markdown-tree.ts';
import { InlineText } from './InlineText.tsx';

type Table = Extract<Block, { kind: 'table' }>;

const Row = ({ cells, as: Tag }: { cells: readonly Cell[]; as: 'th' | 'td' }): ReactElement => (
  <tr>
    {cells.map(({ align, inside }, at) => (
      // oxlint-disable-next-line react/no-array-index-key
      <Tag key={at} className={align === undefined ? undefined : `to-${align}`} dir="auto">
        <InlineText of={inside} />
      </Tag>
    ))}
  </tr>
);

// A table that scrolls to the side by itself.
export const MarkdownTable = ({ head, rows }: Omit<Table, 'kind'>): ReactElement => (
  <div className="wide">
    <table>
      <thead>
        <Row cells={head} as="th" />
      </thead>
      <tbody>
        {rows.map((cells, at) => (
          // oxlint-disable-next-line react/no-array-index-key
          <Row key={at} cells={cells} as="td" />
        ))}
      </tbody>
    </table>
  </div>
);
