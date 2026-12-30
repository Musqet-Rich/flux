import type { PushSignUp } from '@flux/protocol';

// What this browser lets the app do. `pretend`: the boxes are made up. `insecure`: the page came without https. `home-screen`: only
// once Flux was added there, as on an iPhone.
export type PushMay =
  | 'pretend'
  | 'insecure'
  | 'home-screen'
  | 'impossible'
  | 'not-asked'
  | 'allowed'
  | 'refused';

// The browser's part of the notifications.
export interface PushBrowser {
  may: () => PushMay;
  // Asks the person. Only in a press of theirs, or a browser refuses by itself.
  request: () => Promise<void>;
  // How it is signed up now.
  has: () => Promise<PushSignUp | undefined>;
  // Signs up for this key, in place of any other.
  signUp: (key: string) => Promise<PushSignUp>;
  signOff: () => Promise<void>;
}

const patience = 10_000;

// An iPad says that it is a Mac, but no Mac has a screen to touch.
const isApplePhone = ({ userAgent, maxTouchPoints }: Navigator): boolean =>
  /iPhone|iPad|iPod/u.test(userAgent) || (userAgent.includes('Macintosh') && maxTouchPoints > 1);

const mayOf = (page: Window): PushMay => {
  if (!page.isSecureContext) return 'insecure';
  const { navigator } = page;
  if (!('serviceWorker' in navigator && 'PushManager' in page && 'Notification' in page)) {
    const isOnScreen = page.matchMedia('(display-mode: standalone)').matches;
    return isApplePhone(navigator) && !isOnScreen ? 'home-screen' : 'impossible';
  }
  const { permission } = Notification;
  if (permission === 'granted') return 'allowed';
  return permission === 'denied' ? 'refused' : 'not-asked';
};

// As it goes over the line: base64 for addresses, without its padding.
const written = (key: ArrayBuffer | null): string =>
  btoa(String.fromCodePoint(...new Uint8Array(key ?? new ArrayBuffer(0))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

const signUpOf = (subscription: PushSubscription): PushSignUp => ({
  key: written(subscription.options.applicationServerKey),
  endpoint: subscription.endpoint,
  p256dh: written(subscription.getKey('p256dh')),
  auth: written(subscription.getKey('auth')),
});

// One that does not start would be waited for without end.
const inTime = async <A>(work: Promise<A>): Promise<A> => {
  const { promise, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    reject(new DOMException('the service worker did not start', 'TimeoutError'));
  }, patience);
  try {
    return await Promise.race([work, promise]);
  } finally {
    clearTimeout(timer);
  }
};

export const pushBrowser = (page: Window): PushBrowser => {
  const workers = page.navigator.serviceWorker;
  const now = async (): Promise<PushSubscription | null> => {
    const registration = await workers.getRegistration('/');
    return (await registration?.pushManager.getSubscription()) ?? null;
  };
  const started = async (): Promise<ServiceWorkerRegistration> => {
    // Each time, so that the browser looks for a newer one.
    await workers.register('/service-worker.js', { scope: '/' });
    return workers.ready;
  };
  return {
    may: () => mayOf(page),
    request: async () => {
      if (mayOf(page) === 'not-asked') await Notification.requestPermission();
    },
    has: async () => {
      const subscription = await now();
      return subscription === null ? undefined : signUpOf(subscription);
    },
    signUp: async (key) => {
      const { pushManager } = await inTime(started());
      const before = await pushManager.getSubscription();
      // It holds one, and refuses another key.
      if (before !== null && signUpOf(before).key !== key) await before.unsubscribe();
      return signUpOf(
        await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }),
      );
    },
    signOff: async () => {
      if (!['allowed', 'refused', 'not-asked'].includes(mayOf(page))) return;
      await (await now())?.unsubscribe();
    },
  };
};
