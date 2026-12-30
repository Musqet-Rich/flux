import type { Notifications } from '@flux/protocol';
import type { ReactElement } from 'react';

type Quiet = NonNullable<Notifications['quiet']>;

interface Props {
  quiet: Quiet;
  isOff: boolean;
  pick: (quiet: Quiet) => void;
}

const ends = [
  { end: 'from', label: 'Quiet from' },
  { end: 'to', label: 'Quiet until' },
] as const;

// From when to when it is quiet, and by the clock of which place.
export const QuietTimes = ({ quiet, isOff, pick }: Props): ReactElement => (
  <>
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
    <output className="small">
      {quiet.from === quiet.to ? 'Both are the same time, so it is never quiet.' : null}
    </output>
    <p className="small muted">By the clock in {quiet.zone}.</p>
  </>
);
