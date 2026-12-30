import type { SessionRow } from '@flux/protocol';

import type { SessionView } from '../connection/live-session.ts';

export interface RunningTurn {
  // What the agent is doing now, if it says.
  doing: string | undefined;
  // The turn that Stop names, if there is one to stop.
  stops: string | undefined;
}

// The turn that runs in a session, as its box says. Nothing if none does.
export const runningTurn = (
  { state }: SessionRow,
  { tools, writing }: Pick<SessionView, 'tools' | 'writing'>,
): RunningTurn | undefined => {
  // It comes between two turns, and Stop names the last one.
  if (state?.doing === 'compact') return { doing: undefined, stops: state.turn?.id };
  if (state?.run !== 'working') return undefined;
  const turn = state.turn?.id;
  const tool = tools.findLast((one) => one.turn === turn && one.state === 'running');
  const isTurn = state.doing === 'turn';
  const words = writing?.turn === turn && turn !== undefined ? 'Writing' : undefined;
  return {
    doing: isTurn ? (tool?.title ?? words) : undefined,
    stops: isTurn ? turn : undefined,
  };
};
