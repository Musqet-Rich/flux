import type { SessionRow } from '@flux/protocol';

import { team } from '../team/team.ts';
import { whoStopped } from '../team/who-stopped.ts';
import type { ToolPlace } from './flux-tool.ts';

export interface Stopped {
  readonly text: string;
  // Whether no turn runs there any more, so that the rest can be done.
  readonly isOver: boolean;
}

// How long to wait until a turn is over, in milliseconds. The agent is ended if it takes long to stop.
const within = 30_000;

const isBusy = ({ state }: SessionRow): boolean => (state?.doing ?? 'none') !== 'none';

const byOperator = ({ store }: ToolPlace, session: string): string => {
  const last = whoStopped(store, session);
  return last?.did === 'stopped' && last.by === 'operator'
    ? ' The operator stopped it too, so leave it until they ask for it.'
    : '';
};

// Stops the turn of a session for its manager, and waits until it is over (6-director, 3.4).
export const stopForManager = async (place: ToolPlace, row: SessionRow): Promise<Stopped> => {
  const { store } = place;
  const { session, state } = row;
  if (!isBusy(row)) return { text: 'There was no turn to stop.', isOver: true };
  const turn = state?.turn?.id;
  const notYet =
    'It is just getting ready for a turn, and cannot be stopped yet. Try again in a moment.';
  if (turn === undefined) return { text: notYet, isOver: false };
  const [came] = await place.orders(
    [{ to: session, name: 'session.stop', args: { turn } }],
    within,
  );
  const result = came?.result;
  // The log may be closed by now, and must not be read.
  if (!result) {
    const text = 'It was told to stop, and its turn is not over yet. Look at it with flux_read.';
    return { text, isOver: false };
  }
  if (result.state === 'done') {
    return { text: `Its turn was stopped.${byOperator(place, session)}`, isOver: true };
  }
  const now = team.row(store, session);
  if (now && !isBusy(now)) {
    return { text: `Its turn was over already.${byOperator(place, session)}`, isOver: true };
  }
  if (now?.state?.doing === 'stop' || now?.state?.turn?.id === turn) {
    return {
      text: `Its turn is being stopped already, or cannot be stopped now.${byOperator(place, session)}`,
      isOver: false,
    };
  }
  return { text: 'That turn was over, and the next one has begun.', isOver: false };
};
