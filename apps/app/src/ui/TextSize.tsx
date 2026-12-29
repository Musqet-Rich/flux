import type { ReactElement } from 'react';
import { useId } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { DeviceLook } from '../page/device-look.ts';
import { deviceLook } from '../page/device-look.ts';

const { smallest, usual, largest } = deviceLook;

// Of this device only, so it needs no box.
export const TextSize = ({ look }: { look: DeviceLook }): ReactElement => {
  const name = useId();
  const about = useId();
  const size = useWatched(look.size);
  // Not `disabled`: at the last step the button would lose the focus.
  const step = (by: number, end: number, label: string, text: string): ReactElement => (
    <button
      type="button"
      className="btn"
      aria-label={label}
      aria-disabled={size === end}
      onClick={() => {
        look.setSize(size + by);
      }}
    >
      {text}
    </button>
  );
  return (
    <div className="setting">
      <div className="set">
        <span id={name}>Text size</span>
        <fieldset className="acts" aria-labelledby={name} aria-describedby={about}>
          {step(-1, smallest, 'Smaller text', 'A−')}
          <output>
            {size}
            {size === usual ? ' (default)' : ''}
          </output>
          {step(1, largest, 'Larger text', 'A+')}
        </fieldset>
      </div>
      <p id={about} className="small muted">
        Applies at once, on this device only.
      </p>
    </div>
  );
};
