import type { ReactElement } from 'react';
import { memo } from 'react';

import { textParts } from '../chat/text-parts.ts';

const Drawn = ({ text }: { text: string }): ReactElement => (
  <>
    {textParts(text).map((part, at) =>
      part.kind === 'code' ? (
        // The parts of a text have no names, and only the last one ever changes.
        // oxlint-disable-next-line react/no-array-index-key
        <pre key={at} className="code">
          <code>{part.text}</code>
        </pre>
      ) : (
        // oxlint-disable-next-line react/no-array-index-key
        <p key={at} className="words" dir="auto">
          {part.spans.map(({ text: span, link }, place) =>
            link === undefined ? (
              span
            ) : (
              // oxlint-disable-next-line react/no-array-index-key
              <a key={place} href={link} target="_blank" rel="noopener noreferrer">
                {span}
              </a>
            ),
          )}
        </p>
      ),
    )}
  </>
);

// What an agent or a person wrote. React puts it in as text, so nothing in it can become part of
// the page.
export const PlainText = memo(Drawn);
