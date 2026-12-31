import { buildStamp } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useState } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import { boxInfo } from '../model/box-info.ts';
import { boxChoices } from '../new/box-choices.ts';
import type { AppParts } from '../page/app-parts.ts';
import { versionText } from '../page/version-text.ts';
import { HelpTeam } from './HelpTeam.tsx';
import { OptField } from './OptField.tsx';
import { ReportProblem } from './ReportProblem.tsx';

const keys: readonly [string, string][] = [
  ['Enter', 'Send. On a touch screen: new line'],
  ['Ctrl or Cmd, and Enter', 'Send the other way: steer or queue'],
  ['Shift and Enter', 'New line'],
  ['Ctrl or Cmd, and K', 'Search'],
  ['Alt, and arrow up or down', 'In the list: move the session that has the focus'],
  ['Esc', 'Close'],
];

// How Flux is used, and what to do if it does not work.
export const HelpPage = ({ parts: { connection } }: { parts: AppParts }): ReactElement => {
  const { values } = useWatched(connection.values);
  const { boxes } = useWatched(connection.boxes);
  const [chosen, setChosen] = useState<string | null>(null);
  const { all, meant } = boxChoices(boxes, values, chosen);
  const info = meant && boxInfo(values, meant.box);
  return (
    <div className="members">
      <h4>Keys</h4>
      <dl className="keys">
        {keys.map(([key, does]) => (
          <div key={key}>
            <dt className="muted">{key}</dt>
            <dd>{does}</dd>
          </div>
        ))}
      </dl>
      <h4>Guide</h4>
      <p>
        The left is what you pick, the middle is the conversation, and the right is the details of
        whatever you picked.
      </p>
      <HelpTeam />
      <h4>Something does not work</h4>
      <p className="muted">{versionText(buildStamp)}</p>
      {all.length > 1 ? (
        <div className="opts">
          <OptField
            label="On which box? Its name is not in the report."
            value={meant?.box}
            options={all.map(({ box, name }) => ({ value: box, name }))}
            isOff={false}
            pick={(box) => {
              setChosen(box ?? null);
            }}
          />
        </div>
      ) : null}
      <ReportProblem info={info} agent={info?.agents?.[0]} />
    </div>
  );
};
