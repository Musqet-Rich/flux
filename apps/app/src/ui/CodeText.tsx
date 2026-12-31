import type { ReactElement } from 'react';

import { hiddenMarks } from '../files/hidden-marks.ts';

// The text of code or of a file, with a mark for each character in it that cannot be seen.
export const CodeText = ({ text }: { text: string }): ReactElement => (
  <>
    {hiddenMarks(text).map(({ text: part, isMark }, at) =>
      isMark ? (
        // The parts of a text have no names, and only the last one ever changes.
        // oxlint-disable-next-line react/no-array-index-key
        <span key={at} className="hidden-mark">
          {part}
        </span>
      ) : (
        part
      ),
    )}
  </>
);
