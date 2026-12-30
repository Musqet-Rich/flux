import type { ReactElement } from 'react';
import { useState } from 'react';

import { useSetting } from '../hooks/useSetting.ts';
import type { AppParts } from '../page/app-parts.ts';
import { NameField } from './NameField.tsx';
import { SettingState } from './SettingState.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'changes'>;
  box: string;
  // What it is called now, chosen or not.
  name: string;
}

// What a box is called on all devices. Without a name of its own it goes by that of its computer.
export const BoxName = ({ parts, box, name }: Props): ReactElement => {
  const state = useSetting(parts, 'name', box);
  const { value, isKnown } = state;
  // What is typed and not saved.
  const [typed, setTyped] = useState<string>();
  const next = typed?.trim() ?? '';
  const canSave = isKnown && next !== '' && next !== value;
  const save = (chosen: string | null): void => {
    parts.changes.change('name', chosen, box);
    setTyped(undefined);
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) save(next);
      }}
    >
      <div className="set">
        <NameField usual={name} value={typed ?? value ?? ''} isOff={!isKnown} type={setTyped} />
        <button type="submit" className="btn" disabled={!canSave}>
          Save
        </button>
        {value === null ? null : (
          <button
            type="button"
            className="btn"
            disabled={!isKnown}
            onClick={() => {
              save(null);
            }}
          >
            Use the name of its computer
          </button>
        )}
      </div>
      <SettingState {...state} />
    </form>
  );
};
