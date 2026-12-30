import type { RunningBox } from './start-box.ts';

// Does what is due as soon as something is written, as fluxd does.
export const lookAlways = ({ store, sessions }: Pick<RunningBox, 'store' | 'sessions'>): void => {
  store.watch(() => {
    queueMicrotask(() => {
      sessions.look();
    });
  });
};
