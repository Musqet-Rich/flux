import type { ReactElement } from 'react';

import { useSetting } from '../hooks/useSetting.ts';
import type { BoxOffer } from '../model/default-options.ts';
import { defaultOptions } from '../model/default-options.ts';
import { modelText } from '../model/model-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Notes } from './Notes.tsx';
import { SelectRow } from './SelectRow.tsx';
import { SettingState } from './SettingState.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'changes'>;
  agent: string;
  boxes: readonly BoxOffer[];
}

// The model and effort of every session of one agent that has none of its own.
export const ModelDefaults = ({ parts, agent, boxes }: Props): ReactElement => {
  const model = useSetting(parts, 'model', agent);
  const effort = useSetting(parts, 'effort', agent);
  const all = defaultOptions(boxes, { model: model.value, effort: effort.value });
  const { change } = parts.changes;
  return (
    <fieldset className="group">
      <legend>{modelText.agentName(agent)}</legend>
      <SelectRow
        label="Model"
        value={model.value}
        options={all.models}
        isOff={!model.isKnown}
        pick={(value) => {
          change('model', value, agent);
        }}
        about={
          <Notes
            of={[
              'For every session with no model of its own, also those that run. Applies from the next request.',
              ...all.modelNotes,
            ]}
          />
        }
      >
        <SettingState {...model} />
      </SelectRow>
      <SelectRow
        label="Effort"
        value={effort.value}
        options={all.efforts}
        isOff={!effort.isKnown}
        pick={(value) => {
          change('effort', value, agent);
        }}
        about={<Notes of={['Applies from the next turn.', ...all.effortNotes]} />}
      >
        <SettingState {...effort} />
      </SelectRow>
    </fieldset>
  );
};
