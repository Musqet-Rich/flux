import type { RunningBox } from './start-box.ts';

// Does this right after the write by which a session is not at work any more, before anybody else can.
export const onceIdle = ({ store, state }: RunningBox, session: string, then: () => void): void => {
  const unwatch = store.watch(() => {
    if (state(session)?.doing !== 'none') return;
    unwatch();
    then();
  });
};
