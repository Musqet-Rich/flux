import type { ReactElement } from 'react';
import { createElement } from 'react';

import { useMaths } from '../hooks/useMaths.ts';
import type { MathsNode } from '../maths/maths-node.ts';

const draw = ({ name, attributes, words, children }: MathsNode): ReactElement =>
  createElement(
    name,
    {
      ...attributes,
      className: words.length === 0 ? undefined : words.map((word) => `maths-${word}`).join(' '),
    },
    ...children.map((child) => (typeof child === 'string' ? child : draw(child))),
  );

// A formula, in a sentence or in a line of its own. `raw`: as it was written, shown if it cannot be drawn.
export const Formula = ({
  tex,
  raw,
  isBlock = false,
}: {
  tex: string;
  raw: string;
  isBlock?: boolean;
}): ReactElement | string => {
  const made = useMaths(tex, isBlock);
  if (!isBlock) return made === undefined ? raw : draw(made);
  if (made === undefined) {
    return (
      <p className="words" dir="auto">
        {raw.trimEnd()}
      </p>
    );
  }
  return (
    // Reached with the keys, as it scrolls to the side.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <section className="formula" aria-label="Formula" tabIndex={0}>
      {draw(made)}
    </section>
  );
};
