import type { Report } from '@flux/protocol';
import type { ReactElement, ReactNode } from 'react';

import { reportText } from '../chat/report-text.ts';
import { Markdown } from './Markdown.tsx';

interface Props {
  // Whose it is.
  of: ReactNode;
  report: Report;
  // Its words stand right above.
  isSaid?: boolean;
  // It stands for the earlier ones as well.
  isUpTo?: boolean;
}

const Written = ({ text }: { text: string }): ReactElement => (
  <div className="ag">
    <Markdown text={text} />
  </div>
);

// What a session told its manager.
export const ReportCard = (props: Props): ReactElement => {
  const { of, report, isSaid = false, isUpTo = false } = props;
  const { status, next } = report;
  const byFlux = reportText.byFlux(report);
  return (
    <div className="told">
      <p className="small muted">
        {of}: {reportText.about(report)}
      </p>
      {byFlux === undefined ? null : <p className="small muted">{byFlux}</p>}
      {isUpTo ? <p className="small muted">This one and all before it.</p> : null}
      {isSaid ? null : <Written text={status} />}
      {typeof next === 'string' && next.trim() !== '' ? (
        <>
          <p className="small muted">Next:</p>
          <Written text={next} />
        </>
      ) : null}
    </div>
  );
};
