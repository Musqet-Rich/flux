import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// What is inside a notification, as JSON, for the service worker of the app (3-security, 3.8). It is
// encrypted for that one app. An app that cannot read one shows that something needs a look, as a
// browser may take the permission away from an app that shows nothing.
export interface PushNotice {
  // For people: what it is about, and what that needs.
  title: string;
  text: string;
  // Of two with one tag, the later takes the place of the first.
  tag: string;
  // The session to open. Missing if it is about none.
  session?: string | undefined;
  // When what the text speaks of will be. The app says it in the time of its own device.
  at?: number | undefined;
}

const { isShape, isOptional, isText } = guards;

export const pushNotice: Guard<PushNotice> = isShape<PushNotice>({
  title: isText(300),
  text: isText(1000),
  tag: isText(200),
  session: isOptional(ids.isSession),
  at: isOptional(fields.isTime),
});
