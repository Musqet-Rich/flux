import type { KeyboardEvent, ReactElement } from 'react';
import { useId, useRef } from 'react';

export interface Line<T> {
  value: T;
  name: string;
  about?: string | undefined;
  isOff?: boolean;
  // There is more to fill in once it is chosen.
  hasMore?: boolean;
}

interface Props<T> {
  label: string;
  value: T;
  options: readonly Line<T>[];
  isStill: boolean;
  pick: (value: T) => void;
  // One was chosen for good: by a tap, Space or Enter. The arrow keys only go through them.
  done?: () => void;
}

// Chosen by the keyboard, as Space makes no click on the line that is chosen already. The key is used up, or
// it would also press the button that the keyboard goes back to.
const use = (event: KeyboardEvent, isIt: boolean, end: (() => void) | undefined): void => {
  if (end === undefined || !isIt) return;
  event.preventDefault();
  end();
};

// Things of which one is chosen, each on a line with what there is to say of it.
export const ChoiceList = <T,>(props: Props<T>): ReactElement => {
  const { label, value, options, isStill, pick, done } = props;
  const id = useId();
  // A browser makes a click of an arrow key too.
  const isByArrow = useRef(false);
  return (
    <fieldset className="choice-list" disabled={isStill}>
      <legend>{label}</legend>
      {options.map(({ value: one, name, about, isOff = false, hasMore = false }, at) => {
        const end = hasMore ? undefined : done;
        const its = `${id}${String(at)}`;
        // By what it is, not where: the list may come between the two halves of a press.
        return (
          <label key={JSON.stringify(one)}>
            <input
              type="radio"
              name={id}
              checked={one === value}
              disabled={isOff}
              aria-labelledby={its}
              aria-describedby={about === undefined ? undefined : `${its}about`}
              onChange={() => {
                pick(one);
              }}
              onClick={() => {
                if (!isByArrow.current) end?.();
              }}
              onKeyDown={(event) => {
                isByArrow.current = event.key.startsWith('Arrow');
                use(event, event.key === 'Enter', end);
              }}
              onKeyUp={(event) => {
                isByArrow.current = false;
                use(event, event.key === ' ' && event.currentTarget.checked, end);
              }}
            />
            <span>
              <bdi id={its}>{name}</bdi>
              {about === undefined ? null : (
                <span id={`${its}about`} className="small muted" dir="auto">
                  {about}
                </span>
              )}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
};
