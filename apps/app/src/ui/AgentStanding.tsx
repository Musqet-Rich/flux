import type { BoxInfo, OfferedAgent } from '@flux/protocol';
import type { ReactElement } from 'react';

import { testedText } from '../model/tested-text.ts';
import { ReportProblem } from './ReportProblem.tsx';

interface Props {
  agent: OfferedAgent;
  // What its box says of itself.
  info: BoxInfo | undefined;
}

// An agent on a box, and whether Flux was tested with it.
export const AgentStanding = ({ agent, info }: Props): ReactElement => {
  const { mark, about } = testedText.standing(agent);
  return (
    <div className="standing">
      <p>
        <b>{testedText.nameOf(agent)}</b>
        {mark === undefined ? null : (
          <span className={mark === 'Tested' ? 'mark' : 'mark warn'}>{mark}</span>
        )}
      </p>
      <p className="small muted">{about}</p>
      {mark === 'Untested' ? <ReportProblem {...{ info, agent }} /> : null}
    </div>
  );
};
