import type { ReactElement } from 'react';
import { useRef, useState } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { carryOver } from '../update/carry-over.ts';
import { losses } from '../update/losses.ts';

interface Props {
  parts: AppParts;
  // Whether it can be put off.
  canWait?: boolean;
}

// Says that a newer app is served than the one that is open, and loads it at a press and never by itself. The
// place is always there, or a screen reader would not hear what comes into it.
export const ReloadApp = ({ parts, canWait = false }: Props): ReactElement => {
  const newer = useWatched(parts.newer);
  const [later, setLater] = useState<string>();
  // What would be lost, once somebody has asked for it all the same.
  const [named, setNamed] = useState<readonly string[]>([]);
  const place = useRef<HTMLOutputElement>(null);
  const reload = (): void => {
    const lost = losses.of(parts, document);
    if (lost.some((one) => !named.includes(one))) setNamed(lost);
    else parts.served.load(() => carryOver.take(parts));
  };
  return (
    <output ref={place} tabIndex={-1}>
      {newer === undefined || newer === later ? null : (
        <div className="newer-app">
          <span className="grow">
            A newer version of this app is there: {newer}.
            {named.length === 0
              ? ' What you have written stays.'
              : ` If you load it now, you lose: ${named.join(', ')}.${named.includes(losses.allWritten) ? '' : ' The rest of what you have written stays.'}`}
          </span>
          <button type="button" className="btn" onClick={reload}>
            {named.length === 0 ? 'Reload' : 'Reload all the same'}
          </button>
          {canWait ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setLater(newer);
                setNamed([]);
                place.current?.focus();
              }}
            >
              Later
            </button>
          ) : null}
        </div>
      )}
    </output>
  );
};
