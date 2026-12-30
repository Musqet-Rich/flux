import type { ReactElement } from 'react';
import { useId } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { deviceText } from '../push/device-text.ts';

// Whether this device gets notifications, and the way to change that. The browser asks the person
// only in the press.
export const DeviceNotices = ({ parts: { signUps } }: { parts: AppParts }): ReactElement => {
  const id = useId();
  const view = useWatched(signUps.view);
  const isOn = view.is === 'on' || view.is === 'starting';
  return (
    <div className="setting">
      <div className="set">
        <span>On this device</span>
        {deviceText.canTurnOn(view) ? (
          <button
            type="button"
            className={isOn ? 'btn' : 'btn pri'}
            aria-describedby={id}
            onClick={() => {
              void (isOn ? signUps.turnOff() : signUps.turnOn());
            }}
          >
            {isOn ? 'Turn off' : 'Turn on'}
          </button>
        ) : null}
      </div>
      <output id={id} className="small muted">
        {deviceText.say(view)}
      </output>
    </div>
  );
};
