import type { ReactElement } from 'react';

import type { WholeText } from '../hooks/useWholeText.ts';
import { CopyMessage } from './CopyMessage.tsx';

// What can be done with a message, in a row of its own below it.
export const MessageRow = ({ whole }: { whole: WholeText }): ReactElement | null =>
  whole.text === '' ? null : (
    <div className="does">
      <CopyMessage all={whole.all} />
    </div>
  );
