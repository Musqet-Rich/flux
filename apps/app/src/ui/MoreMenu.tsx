import type { ReactElement, ReactNode } from 'react';

import type { NewAgent } from '../hooks/useNewAgent.ts';
import type { NewUnder } from '../hooks/useNewUnder.ts';
import { testedText } from '../model/tested-text.ts';
import { AgentStanding } from './AgentStanding.tsx';
import { ChoiceList } from './ChoiceList.tsx';
import type { Frame } from './NewMenu.tsx';
import { NewMenu } from './NewMenu.tsx';

interface Props {
  agent: NewAgent;
  team: NewUnder;
  // The name of the box that is meant.
  box: string;
  // Who pays, if that is as usual.
  children: ReactNode;
  frame: Frame;
}

// What seldom has to be chosen for a new session. Whom it reports to stays so for good, so that is shown
// outside too.
export const MoreMenu = (props: Props): ReactElement => {
  const { agent, team, box, children, frame } = props;
  const { all = [], info, meant, pick } = agent;
  const here = all.find((one) => one.id === meant);
  const { short } = team;
  const { isStill } = frame;
  return (
    <NewMenu
      title="More"
      says={short ?? ''}
      shown={short === undefined ? [] : [short]}
      frame={frame}
    >
      {() => (
        <>
          {all.length > 1 ? (
            <ChoiceList
              label="Coding tool"
              value={meant}
              options={all.map((one) => ({ value: one.id, name: testedText.nameOf(one) }))}
              {...{ isStill, pick }}
            />
          ) : (
            <p className="legend">Coding tool</p>
          )}
          {here === undefined ? (
            <p className="note">
              {agent.hasNone
                ? `${box} has none that Flux can run.`
                : `${box} has not said yet which ones it has.`}
            </p>
          ) : (
            <AgentStanding agent={here} info={info} />
          )}
          <ChoiceList
            label="Reports to"
            value={team.value}
            options={team.options}
            isStill={isStill}
            pick={team.pick}
          />
          {children}
        </>
      )}
    </NewMenu>
  );
};
