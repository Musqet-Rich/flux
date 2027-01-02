import type { BoxRepo } from '@flux/protocol';

import { RepoError } from '../src/repos/repo-error.ts';
import type { Leaving, Taken, WorktreeToLeave } from '../src/repos/leave-worktree.ts';
import type { Repos, WorktreeMade, WorktreeWanted } from '../src/repos/open-repos.ts';
import type { SessionParts } from '../src/session/session-parts.ts';
import { noRepos } from './no-repos.ts';

export interface HandRepos {
  readonly repos: SessionParts['repos'];
  // Those that the box knows.
  readonly known: BoxRepo[];
  // From now on it did not get through all folders.
  readonly cutShort: () => void;
  // All that a tool wanted to know of, and what it hears: nothing is wrong, unless the test says so.
  readonly checked: Pick<WorktreeWanted, 'repo' | 'branch'>[];
  readonly answerCheck: (answer: () => Promise<void>) => void;
  // The folders that were looked at for changes without a commit, and what is said of each: there are none,
  // unless the test says so.
  readonly askedClean: string[];
  readonly answerClean: (answer: () => Promise<boolean>) => void;
  // All that was asked for.
  readonly asked: WorktreeWanted[];
  // The next one that waits is there, in this folder, or cannot be had.
  readonly made: (folder: string) => void;
  readonly failed: (error?: Error) => void;
  // Each look at what is in a worktree. It waits until the test says what was found: that it may go
  // with these ignored files, or why not.
  readonly looked: WorktreeToLeave[];
  readonly found: (what: readonly string[] | string | Error) => void;
  // What was done to folders, in order: `take`, `back`, `forget` and `clear`.
  readonly did: string[];
  // The folders that somebody deleted by hand.
  readonly gone: Set<string>;
}

const fine = (): Promise<void> => Promise.resolve();

const handLooks = (): Pick<HandRepos, 'looked' | 'found' | 'did'> &
  Pick<Repos, 'leaving' | 'forget'> => {
  const looked: WorktreeToLeave[] = [];
  const looking: PromiseWithResolvers<Leaving>[] = [];
  const did: string[] = [];
  const does = (what: string): Promise<void> => {
    did.push(what);
    return Promise.resolve();
  };
  const take = (): Taken => {
    did.push('take');
    return {
      put: undefined,
      back: () => void did.push('back'),
      forget: () => does('forget'),
      clear: () => does('clear'),
    };
  };
  return {
    looked,
    did,
    forget: (folder) => does(`forget ${folder}`),
    found: (what) => {
      const one = looking.shift();
      if (!one) throw new TypeError('nobody looks at a worktree');
      if (what instanceof Error) one.reject(what);
      else one.resolve(typeof what === 'string' ? { why: what } : { ignored: what, take });
    },
    leaving: (wanted) => {
      looked.push(wanted);
      const one = Promise.withResolvers<Leaving>();
      looking.push(one);
      return one.promise;
    },
  };
};

const allClean = (): Promise<boolean> => Promise.resolve(true);

const handCleans = (): Pick<HandRepos, 'askedClean' | 'answerClean'> & Pick<Repos, 'isClean'> => {
  const askedClean: string[] = [];
  let answer = allClean;
  return {
    askedClean,
    answerClean: (next) => {
      answer = next;
    },
    isClean: (folder) => {
      askedClean.push(folder);
      return answer();
    },
  };
};

const handList = (): Pick<HandRepos, 'known' | 'cutShort'> & Pick<Repos, 'list'> => {
  const known: BoxRepo[] = [];
  let cut = false;
  return {
    known,
    cutShort: () => {
      cut = true;
    },
    list: () => Promise.resolve({ repos: known, ...(cut && { cut }) }),
  };
};

// Makes no worktree, and waits until the test says what came of each.
export const handRepos = (): HandRepos => {
  const asked: WorktreeWanted[] = [];
  const waiting: PromiseWithResolvers<WorktreeMade>[] = [];
  const checked: HandRepos['checked'] = [];
  let answer = fine;
  const { isClean, ...cleans } = handCleans();
  const { leaving, forget, ...looks } = handLooks();
  const gone = new Set<string>();
  const { list, ...those } = handList();
  return {
    asked,
    checked,
    ...cleans,
    ...looks,
    gone,
    ...those,
    answerCheck: (next) => {
      answer = next;
    },
    repos: {
      list,
      isGone: (folder) => gone.has(folder),
      isClean,
      forget,
      finish: () => Promise.resolve(),
      leaving,
      files: noRepos.files,
      check: ({ repo, branch }) => {
        checked.push({ repo, branch });
        return answer();
      },
      worktree: (wanted) => {
        asked.push(wanted);
        const one = Promise.withResolvers<WorktreeMade>();
        waiting.push(one);
        return one.promise;
      },
    },
    made: (folder) => {
      const { repo } = asked.at(-waiting.length) ?? {};
      if (!repo) throw new TypeError('nobody asked for a worktree');
      waiting.shift()?.resolve({ folder, repo, branch: 'flux-1', text: 'It is made.' });
    },
    failed: (error = new RepoError('No such repo.')) => {
      waiting.shift()?.reject(error);
    },
  };
};
