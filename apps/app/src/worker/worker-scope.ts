// The part of a service worker's world that is used here. The types of the browser's page do not
// have it, and both at once cannot be had.

interface Lasting {
  // The browser may end the worker once this is done.
  waitUntil: (done: Promise<unknown>) => void;
}

export interface PushEvent extends Lasting {
  data: { json: () => unknown } | null;
}

export interface ShownNotice {
  readonly tag: string;
  readonly data: unknown;
  close: () => void;
}

export interface NoticeClick extends Lasting {
  notification: ShownNotice;
}

export interface WorkerWindow {
  readonly visibilityState: string;
  focus: () => Promise<unknown>;
  postMessage: (message: unknown) => void;
}

export interface WorkerScope {
  registration: {
    showNotification: (title: string, options: object) => Promise<void>;
    getNotifications: () => Promise<ShownNotice[]>;
  };
  clients: {
    matchAll: (options: object) => Promise<WorkerWindow[]>;
    openWindow: (address: string) => Promise<unknown>;
    claim: () => Promise<void>;
  };
  skipWaiting: () => Promise<void>;
  addEventListener: {
    (type: 'install' | 'activate', heard: (event: Lasting) => void): void;
    (type: 'push', heard: (event: PushEvent) => void): void;
    (type: 'notificationclick', heard: (event: NoticeClick) => void): void;
  };
}
