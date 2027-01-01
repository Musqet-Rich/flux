import type { ReactElement } from 'react';

import type { NewModel } from '../hooks/useNewModel.ts';
import type { Option } from '../model/model-options.ts';
import { modelText } from '../model/model-text.ts';
import { rowText } from '../new/row-text.ts';
import { ChoiceList } from './ChoiceList.tsx';
import type { Frame } from './NewMenu.tsx';
import { NewMenu } from './NewMenu.tsx';

interface Props {
  model: NewModel;
  // The name of the box that is meant.
  box: string;
  frame: Frame;
}

// Whose choice the default is, said at its line with what its box says of it.
const withDefault = (options: readonly Option[], isFromSettings: boolean): Option[] => {
  const whose = isFromSettings ? 'Chosen in Settings, Defaults.' : "The agent's own choice.";
  return options.map(({ value, name, about }) => ({
    value,
    name,
    about: value === null ? [whose, about].filter(Boolean).join(' ') : about,
  }));
};

// What a new session runs on. With the default it goes on following that.
export const ModelMenu = ({ model, box, frame }: Props): ReactElement | null => {
  const { tool, options, isKnown, choice, fromSettings, pick } = model;
  const { meant } = options;
  const { isStill } = frame;
  // That nothing can run there is said on the screen, and its models are no matter then.
  if (!isKnown && (tool.hasNone || tool.trouble !== undefined)) return null;
  const hasEfforts = meant.model !== undefined && meant.model.efforts.length > 0;
  return (
    <NewMenu title="Model" {...rowText.model(model)} frame={frame}>
      {() =>
        isKnown ? (
          <>
            <ChoiceList
              label="Model"
              value={choice.model}
              options={withDefault(options.models, fromSettings.model)}
              pick={(value) => {
                pick({ model: value });
              }}
              isStill={isStill}
            />
            {hasEfforts ? (
              <ChoiceList
                label="Effort"
                value={choice.effort}
                options={withDefault(options.efforts, fromSettings.effort)}
                pick={(value) => {
                  pick({ effort: value });
                }}
                isStill={isStill}
              />
            ) : (
              <p className="note">{meant.model && modelText.noEfforts(meant.model)}</p>
            )}
          </>
        ) : (
          <p className="note">{modelText.unknownText(box)} It starts with the default.</p>
        )
      }
    </NewMenu>
  );
};
