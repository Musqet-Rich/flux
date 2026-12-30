import type { CommandResult, SessionState } from '@flux/protocol';

import { clearWorld, type ClearWorld } from './clear-world.ts';
import { type HandGithub, handGithub } from './hand-github.ts';
import { type HandRepos, handRepos } from './hand-repos.ts';
import { lookAlways } from './look-always.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';

type PullRequests = NonNullable<SessionState['pullRequests']>;

export interface FreshWorld extends Pick<ClearWorld, 'box' | 'starts' | 'given'> {
  readonly hand: HandRepos;
  readonly github: HandGithub;
  // It has had one turn, and rests.
  readonly session: string;
  // An order that clears the context. Gives back its id.
  readonly fresh: (text?: string, more?: object) => string;
  // What came of it, once something has.
  readonly cameOf: (id: string) => Promise<CommandResult>;
  readonly change: (change: Partial<SessionState>) => void;
  // That it has a worktree, and these pull requests.
  readonly works: (...pullRequests: PullRequests) => void;
  // Whether its agent still has all that it knew.
  readonly knowsAll: () => boolean;
}

export const requestOf = (
  number: number,
  state: PullRequests[number]['state'] = 'open',
): PullRequests[number] => ({
  id: `github.com/team/web#${String(number)}`,
  state,
  waits: false,
});

export const freshIn = (
  box: RunningBox,
  session: string,
  text: string,
  more: object = {},
): string =>
  box.command(
    'session.send',
    { message: { text }, mode: 'queue', fresh: true, ...more },
    { to: session },
  );

export const freshWorld = async (options: BoxOptions = {}): Promise<FreshWorld> => {
  const hand = handRepos();
  const github = handGithub();
  const { box, starts, given } = await clearWorld(undefined, {
    repos: hand.repos,
    github,
    ...options,
  });
  const { session } = box.open('hello');
  await box.turns(session, 1);
  lookAlways(box);
  const change = (body: Partial<SessionState>): void => {
    box.store.append([{ kind: 'session.state', session, term: 1, body }]);
  };
  return {
    box,
    starts,
    given,
    hand,
    github,
    session,
    fresh: (text = 'new work', more = {}) => freshIn(box, session, text, more),
    cameOf: async (id) => {
      await box.until(() => box.result(id) !== undefined);
      return box.result(id) as CommandResult;
    },
    change,
    works: (...pullRequests) => {
      change({ folder: '/worktrees/web', branch: 'topic', pullRequests });
    },
    knowsAll: () => box.bodies('note', session).length === 0 && !box.state(session)?.history,
  };
};
