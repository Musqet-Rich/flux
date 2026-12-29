import type { ReactElement } from 'react';

import type { PaysLine } from '../new/who-pays-text.ts';

// Which sign-in will be used, and who pays. What costs money stands out.
export const WhoPays = ({ lines }: { lines: readonly PaysLine[] }): ReactElement => (
  <div className="pays">
    {lines.map(({ text, costs }) => (
      <p key={text} className={`note${costs ? ' costs' : ''}`} dir="auto">
        {text}
      </p>
    ))}
  </div>
);
