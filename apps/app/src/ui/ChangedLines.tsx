import type { ChangedPiece } from '@flux/protocol';
import type { ReactElement } from 'react';
import { memo } from 'react';

import type { LineRun } from '../details/line-runs.ts';
import { lineRuns } from '../details/line-runs.ts';

const Run = ({ run: { is, text } }: { run: LineRun }): ReactElement => {
  if (is === 'new') return <ins>{text}</ins>;
  return is === 'gone' ? <del>{text}</del> : <span>{text}</span>;
};

// The changed lines of a file, each with its sign, and a few around them.
const Lines = ({ pieces }: { pieces: readonly ChangedPiece[] }): ReactElement => (
  // Reached with the keys, as it scrolls to the side.
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
  <section className="wide diff" aria-label="Changed lines" tabIndex={0}>
    <div>
      {pieces.map((piece) => (
        <div key={`${String(piece.before)} ${String(piece.after)}`}>
          <p className="small muted">From line {piece.after === 0 ? piece.before : piece.after}</p>
          <pre dir="ltr">
            {lineRuns(piece).map((run) => (
              <Run key={run.at} run={run} />
            ))}
          </pre>
        </div>
      ))}
    </div>
  </section>
);

// Drawn only once, as there can be thousands.
export const ChangedLines = memo(Lines);
