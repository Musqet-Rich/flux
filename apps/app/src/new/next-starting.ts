import type { CommandState } from '../connection/commander.ts';
import type { Starting } from './new-session.ts';
import type { WorkPlace } from './work-place.ts';
import { workPlace } from './work-place.ts';

type Sent = Extract<Starting, { is: 'sent' }>;

// How a start stands once its command does so, until it is done.
export const nextStarting = (
  now: Sent,
  place: WorkPlace,
  state: Exclude<CommandState, { state: 'done' }>,
): Starting => {
  if (state.state !== 'refused' && state.state !== 'failed') return { ...now, state: state.state };
  const { box } = now;
  // By the operator, who needs not be told.
  return state.code === 'cancelled'
    ? { is: 'nothing' }
    : { is: 'refused', box, ...workPlace.nameOf(place), code: state.code };
};
