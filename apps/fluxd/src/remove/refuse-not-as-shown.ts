import { StartError } from '../start-error.ts';
import type { EndedAgents } from './end-agents.ts';
import { linesOf } from './lines-of.ts';
import type { ReadyToRemove } from './look-before-remove.ts';
import type { WorktreesLooked } from './look-at-worktrees.ts';
import { looked } from './looked.ts';
import { isSameSeen } from './is-same-seen.ts';
import type { ToRemove } from './to-remove.ts';
import { typeAgain } from './type-again.ts';
import { visible } from './visible.ts';

type At = Pick<ToRemove, 'env' | 'home' | 'isWithData'>;

const stop = (at: At, { service, data }: ReadyToRemove, why: string, lines: string[]): never => {
  const had = service === undefined ? '' : ' fluxd itself has ended, and its service is gone.';
  throw new StartError(
    [
      `${why} Nothing was deleted: all of the data is still in ${visible(data)}.${had}`,
      ...lines,
      'To go on, type this. It shows the whole list once more and asks again:',
      `  ${typeAgain(at, data)}`,
    ].join('\n'),
  );
};

// What of the agents may still write into what is about to go. What has the mark of another box is of another
// box, unless one of these does not say its id.
const whatRuns = ({ running, others }: EndedAgents, isUnnamed: boolean): string[] => [
  ...running,
  ...(isUnnamed && others.length > 0
    ? [...others, 'It may be of this box all the same, as a box here has lost its key.']
    : []),
];

const changedIn = (shown: WorktreesLooked, now: WorktreesLooked): string[] =>
  [...now.going, ...now.begun].flatMap((one) => {
    const before = [...shown.going, ...shown.begun].find(({ folder }) => folder === one.folder);
    return before === undefined || isSameSeen(before, one) ? [] : [one.folder];
  });

// With the data, once fluxd and its agents have ended and before anything is deleted: nothing may run any more
// that could still write, and what git ignores has to be what it was when the person was shown it.
export const refuseNotAsShown = async (
  at: At,
  ready: ReadyToRemove,
  agents: EndedAgents,
  plan: WorktreesLooked,
): Promise<void> => {
  const running = whatRuns(agents, ready.box.isUnnamed);
  if (running.length > 0) {
    const head = 'End it first, as it may still write into what would go:';
    stop(at, ready, 'Something that an agent started may still run.', linesOf(head, running));
  }
  const now = await looked.again(at.env, ready.data);
  if (typeof now === 'string') {
    return stop(at, ready, `The worktrees could not be looked at once more: ${now}`, []);
  }
  const changed = changedIn(plan, now);
  if (changed.length > 0) {
    const head = 'What git ignores is not as it was in:';
    stop(at, ready, 'Files were changed after you were shown the list.', [
      ...linesOf(head, changed),
      'If it says this again, a program of yours writes there. End that first.',
    ]);
  }
};
