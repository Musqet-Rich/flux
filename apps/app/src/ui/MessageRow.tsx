import type { ReactElement } from 'react';

import type { WholeText } from '../hooks/useWholeText.ts';
import { copyStops } from '../page/copy-stops.ts';
import { CopyMessage } from './CopyMessage.tsx';

// What can be done with a message, in a row of its own below it. Each button in it is in the one stop for Tab
// that a message has (`copy-stops.ts`).
export const MessageRow = ({ whole }: { whole: WholeText }): ReactElement | null =>
  whole.text === '' ? null : (
    <div ref={copyStops.row} className="does">
      <CopyMessage all={whole.all} />
    </div>
  );
