import type { RunningBox } from './start-box.ts';

// Does what is due as soon as something is written, as fluxd does: once for all that is written in one step.
export const lookAlways = ({ store, sessions }: Pick<RunningBox, 'store' | 'sessions'>): void => {
  let isDue = false;
  store.watch(() => {
    if (isDue) return;
    isDue = true;
    queueMicrotask(() => {
      isDue = false;
      sessions.look();
    });
  });
};
