import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import type { NewAgent } from '../hooks/useNewAgent.ts';
import { testedText } from '../model/tested-text.ts';
import { AgentStanding } from './AgentStanding.tsx';
import { Notes } from './Notes.tsx';
import { OptField } from './OptField.tsx';

interface Props {
  agent: NewAgent;
  // The name of the box that is meant.
  box: string;
  isStill: boolean;
}

// What seldom has to be chosen for a new session.
export const NewMore = ({ agent, box, isStill }: Props): ReactElement => {
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();
  const { all = [], info, meant, lost, pick } = agent;
  const here = all.find((one) => one.id === meant);
  return (
    <>
      {/* It is told also while the rest is closed. */}
      <output className="note">
        <Notes of={[lost]} />
      </output>
      <button
        type="button"
        className="btn more"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => {
          setIsOpen(!isOpen);
        }}
      >
        More
      </button>
      <div id={id} hidden={!isOpen}>
        {all.length > 1 ? (
          <div className="opts">
            <OptField
              label="Coding tool"
              value={meant}
              options={all.map((one) => ({ value: one.id, name: testedText.nameOf(one) }))}
              isOff={isStill}
              pick={pick}
            />
          </div>
        ) : (
          <p className="note">Coding tool</p>
        )}
        {here === undefined ? (
          <p className="note">
            {agent.all === undefined
              ? `${box} has not said yet which ones it has.`
              : `${box} has none that Flux can run, so a session waits until it does.`}
          </p>
        ) : (
          <AgentStanding agent={here} info={info} />
        )}
      </div>
    </>
  );
};
