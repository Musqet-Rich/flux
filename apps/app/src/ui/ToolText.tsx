import type { ReactElement } from 'react';
import { useMemo } from 'react';

import { filesText } from '../details/files-text.ts';
import type { ToolPart } from '../details/split-tool-text.ts';
import { splitToolText } from '../details/split-tool-text.ts';
import { toolsText } from '../details/tools-text.ts';
import { useCopying } from '../hooks/useCopying.ts';
import type { ToolPlace, ToolText as Opened } from '../hooks/useToolText.ts';
import { useToolText } from '../hooks/useToolText.ts';
import type { AppParts } from '../page/app-parts.ts';
import { handFocusBack } from '../page/hand-focus-back.ts';
import { FileLines } from './FileLines.tsx';
import { LoadState } from './LoadState.tsx';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  of: ToolPlace;
}

const Part = ({ part, all }: { part: ToolPart } & Pick<Opened, 'all'>): ReactElement => {
  const { of, text } = part;
  const copying = useCopying(all(part));
  const heading = of === 'both' ? undefined : toolsText.headings[of];
  const label = heading ?? 'Given and gave back';
  if (text === '') return <p className="muted">It gave back no text.</p>;
  return (
    <div>
      <div className="what">
        {heading === undefined ? null : <b>{heading}</b>}
        {copying === undefined ? null : (
          <button
            type="button"
            className="btn"
            aria-label={`Copy: ${label}`}
            aria-disabled={copying.isLoading}
            onClick={copying.press}
          >
            Copy
          </button>
        )}
      </div>
      <FileLines texts={[text]} label={label} />
    </div>
  );
};

// What a tool was given and what it gave back, letter for letter. Asked for when somebody opens it, as it may
// hold anything that an agent has read.
export const ToolText = ({ parts, of }: Props): ReactElement => {
  const reading = useToolText(parts, of);
  const { said, isLoading, isOld, why, more, again, all } = reading;
  const split = useMemo(() => said && splitToolText(said), [said]);
  // If that did not work, `LoadState` says so and has the button.
  const part = said && why === undefined ? filesText.howMuch(said) : undefined;
  const state = { isLoading, why, again: said === undefined ? again : more };
  return (
    <div className="did">
      {split?.map((one) => (
        <Part key={one.of} part={one} all={all} />
      ))}
      {part === undefined ? null : (
        <div className="load">
          <output className="muted">
            {isOld ? 'There is another text by now. Load it again to see it.' : part}
          </output>
          <button
            ref={handFocusBack}
            type="button"
            className="btn"
            aria-disabled={isLoading}
            onClick={isOld ? again : more}
          >
            {isOld ? 'Load again' : 'Show more'}
          </button>
        </div>
      )}
      <LoadState parts={parts} reading={state} gone={toolsText.gone.tool} />
    </div>
  );
};
