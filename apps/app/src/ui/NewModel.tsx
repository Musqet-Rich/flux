import type { ReactElement } from 'react';

import type { NewModel as Model } from '../hooks/useNewModel.ts';
import { modelText } from '../model/model-text.ts';
import { Notes } from './Notes.tsx';
import { OptField } from './OptField.tsx';

interface Props {
  model: Model;
  // The name of the box that is meant.
  box: string;
  isStill: boolean;
}

// What a new session runs on. With the default it goes on following that.
export const NewModel = ({ model, box, isStill }: Props): ReactElement => {
  const { options, isKnown, choice, lost, pick } = model;
  const { meant } = options;
  if (!isKnown) {
    return <p className="note">{modelText.unknownText(box)} It starts with the default.</p>;
  }
  const hasEfforts = meant.model !== undefined && meant.model.efforts.length > 0;
  return (
    <>
      <div className="opts">
        <OptField
          label="Model"
          value={choice.model}
          options={options.models}
          isOff={isStill}
          pick={(value) => {
            pick({ model: value });
          }}
        />

        {hasEfforts ? (
          <OptField
            label="Effort"
            value={choice.effort}
            options={options.efforts}
            isOff={isStill}
            pick={(value) => {
              pick({ effort: value });
            }}
          />
        ) : null}
      </div>
      <output className="note">
        <Notes
          of={[
            lost,
            meant.model?.about ?? undefined,
            hasEfforts || meant.model === undefined ? undefined : modelText.noEfforts(meant.model),
            modelText.lackText(meant, box),
          ]}
        />
      </output>
    </>
  );
};
