import type { ReactElement } from 'react';

import type { AccountLook } from '../hooks/useAccountLook.ts';
import type { PaysLine } from '../new/who-pays-text.ts';

interface Props {
  // For what it describes.
  id: string;
  lines: readonly PaysLine[];
  // How a look at that stands, if there is reason to look once more.
  look?: AccountLook | undefined;
}

// Which sign-in will be used, and who pays. What costs money stands out.
export const WhoPays = ({ id, lines, look }: Props): ReactElement => (
  <>
    <div id={id} className="pays">
      {lines.map(({ text, costs }) => (
        <p key={text} className={`note${costs ? ' costs' : ''}`} dir="auto">
          {text}
        </p>
      ))}
    </div>
    {look && <output className="note">{look.text}</output>}
    {look && (
      <button
        type="button"
        className="btn"
        aria-disabled={look.isLooking}
        onClick={look.isLooking ? undefined : look.again}
      >
        {look.isLooking ? 'Looking…' : 'Look again'}
      </button>
    )}
  </>
);
