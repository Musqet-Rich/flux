import type { ReactElement } from 'react';
import { useId } from 'react';

import { useSetting } from '../hooks/useSetting.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { LightOrDark } from '../page/device-look.ts';
import { SettingState } from './SettingState.tsx';
import { TextSize } from './TextSize.tsx';

const modes: readonly { mode: LightOrDark; name: string }[] = [
  { mode: 'system', name: 'System' },
  { mode: 'light', name: 'Light' },
  { mode: 'dark', name: 'Dark' },
];

// How Flux looks.
export const AppearancePage = ({ parts }: { parts: AppParts }): ReactElement => {
  const name = useId();
  const about = useId();
  const { value, isKnown, change, isUp } = useSetting(parts, 'theme');
  const now = useWatched(parts.look.mode);
  return (
    <>
      <div className="setting">
        <div className="set">
          <span id={name}>Light or dark</span>
          <fieldset className="acts" aria-labelledby={name} aria-describedby={about}>
            {modes.map(({ mode, name: called }) => (
              <button
                key={mode}
                type="button"
                className={mode === now ? 'btn pri' : 'btn'}
                aria-pressed={mode === now}
                disabled={!isKnown}
                onClick={() => {
                  // With its colours as they are.
                  parts.changes.change('theme', { ...value, mode });
                }}
              >
                {called}
              </button>
            ))}
          </fieldset>
        </div>
        <p id={about} className="small muted">
          Applies at once, on every device. System follows each device.
        </p>
        <SettingState {...{ change, isKnown, isUp }} />
      </div>
      <TextSize look={parts.look} />
    </>
  );
};
