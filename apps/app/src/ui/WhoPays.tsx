import type { ReactElement } from 'react';

import type { PaysLine } from '../new/who-pays-text.ts';

interface Props {
  // For what it describes.
  id: string;
  lines: readonly PaysLine[];
}

// Which sign-in will be used, and who pays. What costs money stands out.
export const WhoPays = ({ id, lines }: Props): ReactElement => (
  <div id={id} className="pays">
    {lines.map(({ text, costs }) => (
      <p key={text} className={`note${costs ? ' costs' : ''}`} dir="auto">
        {text}
      </p>
    ))}
  </div>
);
