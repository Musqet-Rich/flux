import type { PushNotice } from '@flux/protocol';
import { ids, pushNotice } from '@flux/protocol';

import { whenText } from '../list/when-text.ts';
import type { PushEvent, WorkerScope } from './worker-scope.ts';

// For one that cannot be read. A browser wants something shown for each that arrives.
const unread: PushNotice = { title: 'Flux', text: 'Something needs a look.', tag: 'flux' };

const read = ({ data }: PushEvent): PushNotice => {
  try {
    const notice = data?.json();
    return pushNotice(notice) ? notice : unread;
  } catch {
    return unread;
  }
};

const sessionOf = (data: unknown): string | undefined =>
  typeof data === 'object' && data !== null && 'session' in data && ids.isSession(data.session)
    ? data.session
    : undefined;

// A time is said as the clock of this device has it, which the box does not know.
const bodyOf = ({ text, at }: PushNotice, now: number): string =>
  at === undefined || at <= now ? text : `${text} That is ${whenText(at, now)}.`;

// The later one about a session takes the place of all before it, also of another turn.
const show = async ({ registration }: WorkerScope, notice: PushNotice): Promise<void> => {
  const { title, tag, session } = notice;
  await registration.showNotification(title, {
    body: bodyOf(notice, Date.now()),
    tag,
    icon: '/icon-192.png',
    data: { session },
  });
  if (session === undefined) return;
  for (const shown of await registration.getNotifications()) {
    if (shown.tag !== tag && sessionOf(shown.data) === session) shown.close();
  }
};

// In the window that is there, or else in a new one. A browser can refuse to bring one to the front.
const open = async ({ clients }: WorkerScope, session: string | undefined): Promise<void> => {
  const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
  const one = windows.find(({ visibilityState }) => visibilityState === 'visible') ?? windows[0];
  const address = session === undefined ? '/' : `/#/session/${session}`;
  try {
    if (one === undefined) throw new TypeError('no window is open');
    await one.focus();
  } catch {
    await clients.openWindow(address);
    return;
  }
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's window takes none: it is always of this app
  if (session !== undefined) one.postMessage({ type: 'flux.open', session });
};

// All that the service worker does: it shows the notifications and opens what they are about
// (3-security, 3.8). It answers no request of the page and keeps no copy of the app, so an update
// never waits for it.
export const showNotices = (scope: WorkerScope): void => {
  scope.addEventListener('install', (event) => {
    event.waitUntil(scope.skipWaiting());
  });
  scope.addEventListener('activate', (event) => {
    event.waitUntil(scope.clients.claim());
  });
  // One after the other: two at the same moment about one session would each close the other.
  let last: Promise<unknown> = Promise.resolve();
  scope.addEventListener('push', (event) => {
    const shown = last.then(() => show(scope, read(event)));
    // One that could not be shown holds up no other.
    last = shown.catch(() => {});
    event.waitUntil(shown);
  });
  scope.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(open(scope, sessionOf(event.notification.data)));
  });
};
