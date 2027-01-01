import type { ReactElement } from 'react';
import { memo } from 'react';

import { textSpans } from '../chat/text-spans.ts';
import { SafeLink } from './SafeLink.tsx';

const Drawn = ({ text }: { text: string }): ReactElement | null => {
  const spans = textSpans(text);
  return spans.length === 0 ? null : (
    <p className="words" dir="auto">
      {spans.map(({ text: span, link, leadsTo }, at) =>
        link === undefined ? (
          span
        ) : (
          // The parts of a text have no names, and only the last one ever changes.
          // oxlint-disable-next-line react/no-array-index-key
          <SafeLink key={at} href={link} leadsTo={leadsTo}>
            {span}
          </SafeLink>
        ),
      )}
    </p>
  );
};

// A text letter for letter: Flux's own, or one that cannot be read as Markdown. React puts it in as
// text, so nothing in it can become part of the page.
export const PlainText = memo(Drawn);
