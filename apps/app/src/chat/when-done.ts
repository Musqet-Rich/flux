import type { CommandState, SentCommand } from '../connection/commander.ts';

// Tells once a command is done, with the answer to it.
export const whenDone = (
  sent: SentCommand,
  tell: (state: CommandState & { state: 'done' }) => void,
): void => {
  const stop = sent.watch(() => {
    const state = sent.now();
    if (state.state !== 'done') return;
    stop();
    tell(state);
  });
};
