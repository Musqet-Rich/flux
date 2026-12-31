import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import { PushSignUps } from '../push/push-sign-ups.ts';
import { dropOldAnswers } from '../update/drop-old-answers.ts';
import type { ServedApp } from '../update/served-app.ts';
import { servedVersion } from '../update/served-version.ts';
import type { Screen } from './screen-of.ts';
import { sendMode } from './send-mode.ts';

// What goes by something that this device has for itself.
export interface DeviceParts {
  // What a normal send does.
  mode: ReturnType<typeof sendMode>;
  // Whether this device gets notifications.
  signUps: PushSignUps;
  // The app as its address serves it now, and its version if it is newer than the one that is open.
  served: ServedApp;
  newer: Watched<string | undefined>;
}

export const deviceParts = (
  connection: Connection,
  {
    lastMode,
    push,
    served,
    isVisible,
  }: Pick<Screen, 'lastMode' | 'push' | 'isVisible'> & Pick<DeviceParts, 'served'>,
): DeviceParts => {
  dropOldAnswers(connection);
  return {
    mode: sendMode(connection.values, lastMode),
    signUps: new PushSignUps({ connection, isVisible, ...push }),
    served,
    newer: servedVersion({ own: served.own, ask: served.version, connection, isVisible }),
  };
};
