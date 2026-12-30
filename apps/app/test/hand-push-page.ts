// A page in a browser that can sign up for notifications, played by hand. Not a test itself.
import { vi } from 'vitest';

interface Held {
  endpoint: string;
  options: { applicationServerKey: ArrayBuffer };
  getKey: (name: string) => ArrayBuffer;
  unsubscribe: () => Promise<boolean>;
}

interface HandPushManager {
  held: () => Held | undefined;
  getSubscription: () => Promise<Held | null>;
  subscribe: (options: { applicationServerKey: string }) => Promise<Held>;
}

interface Permission {
  is: string;
  // What the person says.
  says: string;
  asked: number;
}

export interface HandPushPage {
  page: Window;
  permission: Permission;
  // The worker files that were started.
  registered: string[];
  held: () => Held | undefined;
  // The worker never gets ready.
  hangs: () => void;
}

const bytes = (text: string): ArrayBuffer =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (one) =>
    Number(one.codePointAt(0)),
  ).buffer;

const p256dh = new Uint8Array([4, 251, 255]).buffer;
const auth = new Uint8Array([62, 63]).buffer;

const handPushManager = (): HandPushManager => {
  let held: Held | undefined;
  let [madeWith, count] = ['', 0];
  return {
    held: () => held,
    getSubscription: () => Promise.resolve(held ?? null),
    subscribe: ({ applicationServerKey: key }) => {
      if (held !== undefined) {
        // As a browser does.
        return key === madeWith
          ? Promise.resolve(held)
          : Promise.reject(new DOMException('another key', 'InvalidStateError'));
      }
      count += 1;
      madeWith = key;
      held = {
        endpoint: `https://push.example.net/${String(count)}`,
        options: { applicationServerKey: bytes(key) },
        getKey: (name) => (name === 'auth' ? auth : p256dh),
        unsubscribe: () => {
          held = undefined;
          return Promise.resolve(true);
        },
      };
      return Promise.resolve(held);
    },
  };
};

const handPermission = (): Permission => {
  const permission = { is: 'default', says: 'granted', asked: 0 };
  vi.stubGlobal('Notification', {
    get permission() {
      return permission.is;
    },
    requestPermission: () => {
      permission.asked += 1;
      permission.is = permission.says;
      return Promise.resolve(permission.is);
    },
  });
  return permission;
};

// `more` of the page, and `agent` of its navigator.
export const handPushPage = (more: object = {}, agent: object = {}): HandPushPage => {
  const registered: string[] = [];
  const pushManager = handPushManager();
  const registration = { pushManager };
  const serviceWorker = {
    ready: Promise.resolve(registration),
    register: (file: string) => {
      registered.push(file);
      return Promise.resolve(registration);
    },
    getRegistration: () => Promise.resolve(registered.length > 0 ? registration : undefined),
  };
  const page = {
    isSecureContext: true,
    PushManager: {},
    Notification: {},
    matchMedia: () => ({ matches: false }),
    navigator: { userAgent: 'Chrome', maxTouchPoints: 0, serviceWorker, ...agent },
    ...more,
  };
  return {
    page: page as unknown as Window,
    permission: handPermission(),
    registered,
    held: pushManager.held,
    hangs: () => {
      serviceWorker.ready = new Promise<never>(() => {});
    },
  };
};
