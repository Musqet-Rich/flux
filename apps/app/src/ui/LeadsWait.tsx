import type { ReactElement } from 'react';
import { useState } from 'react';

import { useTeam } from '../hooks/useTeam.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ChooseDirector } from './ChooseDirector.tsx';
import { RowFocus } from './RowFocus.tsx';

const toList = (): void => {
  document.querySelector<HTMLElement>('nav h2')?.focus();
};

// Said above the list while there are Leads and no Director.
export const LeadsWait = ({ parts }: { parts: AppParts }): ReactElement => {
  const { isKnown, director, leads } = useTeam(parts);
  const [isChoosing, setIsChoosing] = useState(false);
  const isWaiting = isKnown && director === undefined && leads.length > 0;
  if (isChoosing && !isWaiting) setIsChoosing(false);
  const many = leads.length === 1 ? '1 Lead waits' : `${String(leads.length)} Leads wait`;
  return (
    <RowFocus rows="leads" otherwise={toList}>
      <div data-rows="leads">
        <output>
          {isWaiting ? (
            <div className="banner">
              <span className="grow">{many} for a Director.</span>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setIsChoosing(true);
                }}
              >
                Choose one…
              </button>
            </div>
          ) : null}
        </output>
        {isChoosing && isWaiting ? (
          <ChooseDirector
            {...{ parts }}
            close={() => {
              setIsChoosing(false);
            }}
          />
        ) : null}
      </div>
    </RowFocus>
  );
};
