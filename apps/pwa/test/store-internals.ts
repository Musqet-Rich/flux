import type { StoreInternals } from '../src/store/store-state.ts';
import { storeState } from '../src/store/store-state.ts';
import { storeOptions } from './store-options.ts';

// A store's insides with no connection and a clock the test runs by hand, for the modules that
// take them directly.

interface Timer {
  fn: () => void;
  ms: number;
}

export const storeInternals = (): {
  i: StoreInternals;
  timers: Timer[];
  // Runs what is waiting on the clock.
  fire: () => void;
} => {
  const timers: Timer[] = [];
  const i: StoreInternals = {
    options: storeOptions({
      socket: () => ({ send() {}, close() {}, on() {} }),
      schedule: (fn, ms) => {
        const timer = { fn, ms };
        timers.push(timer);
        return () => {
          timers.splice(timers.indexOf(timer), 1);
        };
      },
    }),
    state: storeState(),
    logs: new Map(),
    screen: null,
    logUses: new Map(),
    parked: new Map(),
    connection: null,
    pairing: null,
    link: null,
    stash: new Map(),
    serial: Promise.resolve(),
    forget: () => Promise.resolve(),
    sync: null,
    vapidPublicKey: null,
    refreshing: null,
    deviceId: null,
    errorTimer: null,
    connectionError: null,
    soundHush: null,
    files: new Map(),
    thumbLoads: new Map(),
    thumbOwners: new Map(),
    framesSeen: 0,
  };
  return {
    i,
    timers,
    fire: () => {
      for (const { fn } of timers.splice(0)) fn();
    },
  };
};
