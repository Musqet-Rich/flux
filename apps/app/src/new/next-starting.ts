import type { CommandState } from '../connection/commander.ts';
import type { Starting } from './new-session.ts';

type Sent = Extract<Starting, { is: 'sent' }>;

// How a start stands once its command does so, until it is done.
export const nextStarting = (
  now: Sent,
  folder: string,
  state: Exclude<CommandState, { state: 'done' }>,
): Starting => {
  if (state.state !== 'refused' && state.state !== 'failed') return { ...now, state: state.state };
  const { box } = now;
  // By the operator, who needs not be told.
  return state.code === 'cancelled'
    ? { is: 'nothing' }
    : { is: 'refused', box, folder, code: state.code };
};
