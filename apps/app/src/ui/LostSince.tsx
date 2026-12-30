import type { ReactElement } from 'react';

import { SelectRow } from './SelectRow.tsx';

interface Props {
  isLost: boolean;
  setIsLost: (isLost: boolean) => void;
  // By our own clock.
  since: number | undefined;
  setSince: (since: number | undefined) => void;
}

const answers = [
  { value: false, name: 'No' },
  { value: true, name: 'Yes' },
] as const;

// As the field wants it, in the time of this device.
const fieldText = (moment: number | undefined): string => {
  if (moment === undefined) return '';
  const local = moment - new Date(moment).getTimezoneOffset() * 60_000;
  return new Date(local).toISOString().slice(0, 16);
};

// Whoever has a lost member can let in others, and those are to go as well.
export const LostSince = ({ isLost, setIsLost, since, setSince }: Props): ReactElement => (
  <>
    <SelectRow
      label="Was it lost or stolen?"
      value={isLost}
      options={answers}
      pick={setIsLost}
      about="Whoever has it could have added others. If so, they are ticked below."
    />
    {isLost ? (
      <label className="set">
        <span>Since when? If in doubt, say earlier</span>
        <input
          type="datetime-local"
          value={fieldText(since)}
          onChange={({ target }) => {
            const moment = new Date(target.value).getTime();
            setSince(Number.isNaN(moment) ? undefined : moment);
          }}
        />
      </label>
    ) : null}
  </>
);
