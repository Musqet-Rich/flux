// The world of a service worker, played by hand. Not a test itself.
import type { ShownNotice, WorkerScope, WorkerWindow } from '../src/worker/worker-scope.ts';

interface Shown extends ShownNotice {
  title: string;
}

interface HandWindow extends WorkerWindow {
  focused: number;
  told: unknown[];
  refuses: boolean;
}

export interface HandWorker {
  // The notifications that can be seen.
  shown: Shown[];
  // The addresses of new windows.
  opened: string[];
  took: string[];
  hears: string[];
  window: (visibilityState: string) => HandWindow;
  start: () => Promise<void>;
  // Text that is no JSON, a value, or nothing at all.
  push: (data: unknown) => Promise<void>;
  tap: (tag: string) => Promise<void>;
}

const handWindow = (visibilityState: string): HandWindow => {
  const one: HandWindow = {
    visibilityState,
    focused: 0,
    told: [],
    refuses: false,
    focus: () => {
      if (one.refuses) return Promise.reject(new TypeError('not allowed'));
      one.focused += 1;
      return Promise.resolve();
    },
    postMessage: (message) => {
      one.told.push(message);
    },
  };
  return one;
};

// What is on the screen of the device.
const tray = (shown: Shown[]): WorkerScope['registration'] => {
  const drop = (tag: string): void => {
    const at = shown.findIndex((one) => one.tag === tag);
    if (at !== -1) shown.splice(at, 1);
  };
  return {
    showNotification: (title, options) => {
      const { tag, ...rest } = { tag: '', data: undefined, ...options };
      drop(tag);
      const close = (): void => {
        drop(tag);
      };
      shown.push({ title, tag, ...rest, close });
      return Promise.resolve();
    },
    getNotifications: () => Promise.resolve([...shown]),
  };
};

export const handWorker = (install: (scope: WorkerScope) => void): HandWorker => {
  const heard = new Map<string, (event: object) => void>();
  const windows: HandWindow[] = [];
  const [shown, opened, took]: [Shown[], string[], string[]] = [[], [], []];
  const takes = (what: string) => (): Promise<void> => {
    took.push(what);
    return Promise.resolve();
  };
  install({
    registration: tray(shown),
    clients: {
      matchAll: () => Promise.resolve(windows),
      openWindow: (address) => {
        opened.push(address);
        return Promise.resolve();
      },
      claim: takes('claim'),
    },
    skipWaiting: takes('skipWaiting'),
    addEventListener: (type: string, listener: (event: never) => void) => {
      heard.set(type, listener as (event: object) => void);
    },
  });
  const tell = async (type: string, event: object): Promise<void> => {
    const lasting: Promise<unknown>[] = [];
    heard.get(type)?.({ ...event, waitUntil: (done: Promise<unknown>) => lasting.push(done) });
    await Promise.all(lasting);
  };
  return {
    shown,
    opened,
    took,
    hears: [...heard.keys()],
    window: (visibilityState) => {
      const one = handWindow(visibilityState);
      windows.push(one);
      return one;
    },
    start: async () => {
      await tell('install', {});
      await tell('activate', {});
    },
    push: (data) => {
      const json = (): unknown => (typeof data === 'string' ? JSON.parse(data) : data);
      return tell('push', { data: data === undefined ? null : { json } });
    },
    tap: (tag) => tell('notificationclick', { notification: shown.find((one) => one.tag === tag) }),
  };
};
