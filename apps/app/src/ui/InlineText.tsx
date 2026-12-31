import type { ReactElement, ReactNode } from 'react';
import { Fragment } from 'react';

import type { Inline } from '../chat/markdown-tree.ts';
import { CodeText } from './CodeText.tsx';
import { SafeLink } from './SafeLink.tsx';

const draw = (one: Inline): ReactNode => {
  switch (one.kind) {
    case 'text':
      return one.text;
    case 'code':
      return (
        <code>
          <CodeText text={one.text} />
        </code>
      );
    case 'break':
      return <br />;
    case 'check':
      return (
        <>
          <span className="unseen">{one.isDone ? 'Done: ' : 'To do: '}</span>
          <span className="check" aria-hidden="true">
            {one.isDone ? '☑\uFE0E ' : '☐\uFE0E '}
          </span>
        </>
      );
    case 'link':
      return (
        <SafeLink href={one.href} leadsTo={one.leadsTo}>
          <InlineText of={one.inside} />
        </SafeLink>
      );
    case 'strong':
    case 'em':
    case 'del': {
      const Tag = one.kind;
      return (
        <Tag>
          <InlineText of={one.inside} />
        </Tag>
      );
    }
    default:
      return one satisfies never;
  }
};

// What is inside a line of a formatted message.
export const InlineText = ({ of }: { of: readonly Inline[] }): ReactElement => (
  <>
    {of.map((one, at) => (
      // The parts of a text have no names, and only the last one ever changes.
      // oxlint-disable-next-line react/no-array-index-key
      <Fragment key={at}>{draw(one)}</Fragment>
    ))}
  </>
);
