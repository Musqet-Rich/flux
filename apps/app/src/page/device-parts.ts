import type { Connection } from '../connection/connection.ts';
import { PushSignUps } from '../push/push-sign-ups.ts';
import type { Screen } from './screen-of.ts';
import { sendMode } from './send-mode.ts';

// What goes by something that this device keeps for itself.
export interface DeviceParts {
  // What a normal send does.
  mode: ReturnType<typeof sendMode>;
  // Whether this device gets notifications.
  signUps: PushSignUps;
}

export const deviceParts = (
  connection: Connection,
  { lastMode, push, isVisible }: Pick<Screen, 'lastMode' | 'push' | 'isVisible'>,
): DeviceParts => ({
  mode: sendMode(connection.values, lastMode),
  signUps: new PushSignUps({ connection, isVisible, ...push }),
});
