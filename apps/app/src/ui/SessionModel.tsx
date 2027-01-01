import type { ReactElement } from 'react';

import { useSessionModel } from '../hooks/useSessionModel.ts';
import type { FoundSession } from '../list/find-session.ts';
import { modelText } from '../model/model-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Notes } from './Notes.tsx';
import { SelectRow } from './SelectRow.tsx';

interface Props {
  parts: Pick<AppParts, 'actions' | 'clock' | 'connection' | 'lastChosen'>;
  found: FoundSession;
}

const whose = (value: string | null): string =>
  value === null ? 'This session follows the default.' : 'Chosen for this session.';

// What an open session runs on, and what really answered last.
export const SessionModel = ({ parts, found }: Props): ReactElement => {
  const { row } = found;
  const { box, options, isKnown, change, answered } = useSessionModel(parts, found);
  const { chosen, text, isBad } = change;
  const { meant } = options;
  const { choose } = parts.actions;
  const hasEfforts = options.efforts.length > 1;
  return (
    <>
      <SelectRow
        label="Model"
        value={chosen.model}
        options={options.models}
        pick={(model) => {
          choose(row.session, { model });
        }}
        about={
          <>
            <Notes of={[`${whose(chosen.model)} A change applies from the next request.`]} />
            {/* It comes at any moment, and has its room before, or that would push down what stands below it. */}
            <p className="late-note">{modelText.lastAnswer(answered)}</p>
            <Notes of={[isKnown ? undefined : modelText.unknownText(box)]} />
          </>
        }
      />
      <SelectRow
        label="Effort"
        value={chosen.effort}
        options={options.efforts}
        isOff={!hasEfforts}
        pick={(effort) => {
          choose(row.session, { effort });
        }}
        about={
          <Notes
            of={[
              hasEfforts || meant.model === undefined
                ? `${whose(chosen.effort)} A change applies from the next turn.`
                : modelText.noEfforts(meant.model),
              'No agent says which effort it really ran with.',
            ]}
          />
        }
      />
      {isKnown ? <Notes of={[modelText.lackText(meant, box)]} /> : null}
      <output className={isBad ? 'small bad' : 'small'}>{text}</output>
    </>
  );
};
