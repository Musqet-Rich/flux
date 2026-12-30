import { ids } from '@flux/protocol';

const sessionIn = (data: unknown): string | undefined =>
  typeof data === 'object' &&
  data !== null &&
  'type' in data &&
  data.type === 'flux.open' &&
  'session' in data &&
  ids.isSession(data.session)
    ? data.session
    : undefined;

// Opens the session of a notification that was tapped, as the service worker says
// (`worker/show-notices.ts`). By the address, which the page listens to whatever is on it.
export const openFromNotice = ({
  navigator,
  location,
}: Pick<Window, 'navigator' | 'location'>): void => {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    const session = sessionIn(data);
    if (session !== undefined) location.hash = `#/session/${session}`;
  });
  // Else those would wait that came while the page was loading.
  navigator.serviceWorker.startMessages();
};
