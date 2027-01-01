import type { ReactElement } from 'react';

import type { NewView } from '../hooks/useNew.ts';
import { modelText } from '../model/model-text.ts';
import { Notes } from './Notes.tsx';

// What has to be known of the choices for a new session while their menus are closed.
export const NewNotes = ({
  meant,
  repo,
  wrong,
  model,
}: Pick<NewView, 'meant' | 'repo' | 'wrong' | 'model'>): ReactElement => {
  const { tool, team, options, lost, isKnown } = model;
  const isSilent = !isKnown && !tool.hasNone && tool.trouble === undefined;
  const isAway = meant?.isAwake === false;
  return (
    <>
      <output className="note bad">
        <Notes of={[wrong]} />
      </output>
      <output className="note">
        <Notes
          of={[
            isAway ? `${meant.name} is away. A session starts when it is back.` : undefined,
            ...repo.notes
              .filter(({ at }) => at === 'screen')
              .map(({ text, afterAway }) => (isAway ? (afterAway ?? text) : text)),
          ]}
        />
      </output>
      {repo.again === undefined ? null : (
        <button type="button" className="btn" onClick={repo.again}>
          Look for the repos again
        </button>
      )}
      <output className="note">
        {meant === undefined ? null : (
          <Notes
            of={[
              isSilent
                ? `${modelText.unknownText(meant.name)} It starts with the default.`
                : undefined,
              lost,
              modelText.lackText(options.meant, meant.name),
            ]}
          />
        )}
      </output>
      <output className="note">
        <Notes of={[tool.lost, team.note]} />
      </output>
    </>
  );
};
