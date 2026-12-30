import type { CommandArgs, SessionRow } from '@flux/protocol';

import { commandFacts } from '../chat/command-facts.ts';
import type { ListedCommand } from '../connection/commander.ts';
import type { ModelChoice } from './offered-models.ts';

const { argsOf, asOf, isLost, failureText } = commandFacts;

export interface ModelChange {
  // What is chosen for the session, with what was asked for and is on its way.
  chosen: ModelChoice;
  // How the last change stands, if it is not done.
  text: string | undefined;
  isBad: boolean;
}

interface Where {
  // The name of the box, whether it is awake, and whether there is a line to any.
  box: string;
  isAwake: boolean;
  isUp: boolean;
  now: number;
  // What the box has taken and this row does not say yet.
  taken: CommandArgs['session.model'];
}

const textOf = (one: ListedCommand, { box, isAwake, isUp }: Where): string => {
  if (isLost(one.state)) return failureText(one);
  if (one.state.state === 'sending' && !isUp) {
    return 'There is no connection. Keep this page open: it is sent once there is one.';
  }
  return isAwake ? `Being changed on ${box}.` : `${box} applies this when it wakes.`;
};

// The model and effort chosen for a session, and what became of the last change of them.
export const modelChange = (
  { session, state }: Pick<SessionRow, 'session' | 'state'>,
  all: readonly ListedCommand[],
  where: Where,
): ModelChange => {
  const own = all
    .filter(({ name, to }) => name === 'session.model' && to === session)
    .map((one) => asOf(where.now, one))
    .toSorted((a, b) => a.made - b.made);
  const asked = own
    .filter((one) => !isLost(one.state))
    .map((one) => argsOf(one, 'session.model') ?? {});
  const chosen = { model: state?.model ?? null, effort: state?.effort ?? null };
  for (const { model, effort } of [where.taken, ...asked]) {
    if (model !== undefined) chosen.model = model;
    if (effort !== undefined) chosen.effort = effort;
  }
  const last = own.at(-1);
  return {
    chosen,
    text: last && textOf(last, where),
    isBad: last !== undefined && isLost(last.state),
  };
};
