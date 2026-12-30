import type { ReactElement } from 'react';

import { whenText } from '../list/when-text.ts';
import { CopyButton } from './CopyButton.tsx';
import { QrCode } from './QrCode.tsx';
import { ShareButton } from './ShareButton.tsx';
import { StepTitle } from './StepTitle.tsx';

interface Props {
  // It lets somebody in: never in a log, an address or a title.
  link: string;
  // By our own clock.
  until: number;
}

// The link for the new device, as long as it works.
export const InviteLink = ({ link, until }: Props): ReactElement => (
  <>
    <StepTitle text="Open this on the new device" />
    <p>
      Scan the code with its camera, or open the link there. Send it only by a way that nobody else
      can read or write to.
    </p>
    <QrCode text={link} label="Code with the link, for the camera" />
    <code className="link">{link}</code>
    <div className="acts">
      <CopyButton of={link} read={() => link} label="Copy link" />
      <ShareButton text={link} />
    </div>
    <p className="small muted">
      It works once, and ends {whenText(until, until)}. Keep this page open: the link ends when you
      leave it. Six digits to compare come next.
    </p>
  </>
);
