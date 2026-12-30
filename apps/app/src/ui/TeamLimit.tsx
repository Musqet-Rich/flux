import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import { useTeamLimit } from '../hooks/useTeamLimit.ts';
import type { AppParts } from '../page/app-parts.ts';
import { SettingState } from './SettingState.tsx';

const sort = 'team-limit';

// Nothing if it is no whole number from 1.
const numberOf = (typed: string): number | undefined => {
  const value = /^\d+$/u.test(typed.trim()) ? Number(typed) : 0;
  return value >= 1 && Number.isSafeInteger(value) ? value : undefined;
};

interface Field {
  id: string;
  text: string;
  type: (text: string) => void;
  isOff: boolean;
  isWrong: boolean;
  canSave: boolean;
}

const NumberField = ({ id, text, type, isOff, isWrong, canSave }: Field): ReactElement => (
  <div className="set">
    <label htmlFor={`${id}field`}>Open Leads, and Builders per Lead</label>
    <span className="acts">
      <input
        id={`${id}field`}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        size={4}
        value={text}
        disabled={isOff}
        aria-invalid={isWrong}
        aria-describedby={id}
        onChange={({ target }) => {
          type(target.value);
        }}
      />
      <button type="submit" className="btn" aria-disabled={!canSave}>
        Save
      </button>
    </span>
  </div>
);

// How many may be open under one manager.
export const TeamLimit = ({ parts }: { parts: AppParts }): ReactElement | null => {
  const { value, isKnown, change, isUp, isShown, over } = useTeamLimit(parts);
  const id = useId();
  // What is typed and not saved.
  const [typed, setTyped] = useState<string>();
  const next = numberOf(typed ?? '');
  const isWrong = typed !== undefined && typed.trim() !== '' && next === undefined;
  if (!isShown) return null;
  return (
    <form
      className="setting"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!isKnown || next === undefined) return;
        if (next !== value) parts.changes.change(sort, next);
        setTyped(undefined);
      }}
    >
      <NumberField
        {...{ id, isWrong }}
        text={typed ?? String(value ?? '')}
        type={setTyped}
        isOff={!isKnown}
        canSave={next !== undefined && next !== value}
      />
      <div id={id} className="small muted">
        How many Leads may be open under the Director, and how many Builders under each Lead.
        Applies at once. 8 is the default. You can bring back more than that yourself.
      </div>
      {over.length === 0 ? null : (
        <p className="small" dir="auto">
          Open now: {over.join(', ')}. None is closed; the next one waits until there is room.
        </p>
      )}
      <SettingState
        {...{ change, isKnown, isUp }}
        instead={isWrong ? 'This has to be a whole number from 1.' : undefined}
      />
    </form>
  );
};
