import type { SessionState } from '@flux/protocol';

import { commandFacts } from '../chat/command-facts.ts';
import type { ListedCommand } from '../connection/commander.ts';
import type { Where } from './wait-text.ts';
import { waitText } from './wait-text.ts';

type State = SessionState | undefined;

// A branch is named only with a worktree of its own. Without it the folder is the operator's.
const isThere = (state: State): boolean =>
  typeof state?.folder === 'string' && typeof state.branch === 'string';

// It had one that was removed, and works nowhere now.
const isGone = (state: State): boolean =>
  typeof state?.branch === 'string' &&
  typeof state.folder !== 'string' &&
  state.run !== 'working' &&
  state.doing === 'none' &&
  state.why !== 'worktree_failed';

export interface Removal {
  // Missing if nobody has asked for it, or it is done.
  text: string | undefined;
  isBad: boolean;
  // It is asked for, and another press adds nothing.
  isAsked: boolean;
  // Something stood in the way, and its box can say what.
  isBlocked: boolean;
}

const words = { is: 'It is removed', being: 'Being removed.' };

// What became of the last time that somebody here asked to remove the worktree of this session.
const removal = (all: readonly ListedCommand[], session: string, where: Where): Removal => {
  const last = all.findLast(({ to, name }) => to === session && name === 'worktree.remove');
  if (last === undefined) {
    return { text: undefined, isBad: false, isAsked: false, isBlocked: false };
  }
  const one = commandFacts.asOf(where.now, last);
  const isBad = commandFacts.isLost(one.state);
  return {
    text: isBad ? commandFacts.failureText(one) : waitText(one, where, words),
    isBad,
    isAsked: !isBad,
    isBlocked: 'code' in one.state && one.state.code === 'not_possible',
  };
};

// The folder of its own that Flux made for a session, for the details.
export const worktree = { isThere, isGone, removal };
