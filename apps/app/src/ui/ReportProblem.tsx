import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import { fluxVersion } from '../page/flux-version.ts';
import type { ProblemFacts } from '../page/problem-report.ts';
import { problemReport } from '../page/problem-report.ts';

// Shows all of the report first. The person sends it, on GitHub.
export const ReportProblem = (facts: Pick<ProblemFacts, 'info' | 'agent'>): ReactElement => {
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();
  const { userAgent } = navigator;
  const { title, body, href } = problemReport({ ...facts, version: fluxVersion, userAgent });
  return (
    <div className="report">
      <button
        type="button"
        className="btn"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => {
          setIsOpen(!isOpen);
        }}
      >
        Report a problem
      </button>
      <div id={id} hidden={!isOpen}>
        <p className="small muted">
          This is all that GitHub gets from Flux when you open it there. You can change it, and
          nobody else sees it until you send it. Then everybody can.
        </p>
        <pre>{`${title}\n\n${body}`}</pre>
        <a className="btn" href={href} target="_blank" rel="noopener noreferrer">
          Open it on GitHub
        </a>
      </div>
    </div>
  );
};
