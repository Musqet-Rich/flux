import type { Notifications } from '@flux/protocol';
import type { ReactElement } from 'react';

import { CheckRow } from './CheckRow.tsx';

type Quiet = NonNullable<Notifications['quiet']>;

interface Props {
  quiet: Notifications['quiet'];
  isOff: boolean;
  pick: (quiet: Quiet | null) => void;
}

const ends = [
  { end: 'from', label: 'Quiet from' },
  { end: 'to', label: 'Quiet until' },
] as const;

// When no notification comes, by the clock of one place. It is the same for every device, so the
// place is said if this device is somewhere else.
export const QuietHours = ({ quiet, isOff, pick }: Props): ReactElement => {
  // Each time, as a device travels.
  const here = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <>
      <CheckRow
        label="Quiet hours"
        isOn={Boolean(quiet)}
        {...{ isOff }}
        pick={(isOn) => {
          pick(isOn ? { from: '22:00', to: '07:00', zone: here } : null);
        }}
        about="What needs you is told when they are over. What only ended is not told later."
      />
      {quiet ? (
        <div className="setting">
          {ends.map(({ end, label }) => (
            <label key={end} className="set">
              <span>{label}</span>
              <input
                type="time"
                required
                value={quiet[end]}
                disabled={isOff}
                onChange={({ target: { value } }) => {
                  // Nothing, while it is being typed.
                  if (value !== '') pick({ ...quiet, [end]: value });
                }}
              />
            </label>
          ))}
          <p className="small muted">By the clock in {quiet.zone}.</p>
          {quiet.zone === here ? null : (
            <button
              type="button"
              className="btn"
              disabled={isOff}
              onClick={() => {
                pick({ ...quiet, zone: here });
              }}
            >
              Use the clock in {here}
            </button>
          )}
        </div>
      ) : null}
    </>
  );
};
