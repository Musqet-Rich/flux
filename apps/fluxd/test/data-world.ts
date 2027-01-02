import type { ToRemove } from '../src/remove/to-remove.ts';
import { type GitWorld, gitWorld, personsClone } from './git-world.ts';
import { type Removal, type RemoveWorld, removeWorld } from './remove-world.ts';
import { wanted } from './wanted.ts';

export interface RemovalWithData extends Removal {
  // What the person was asked. The screen up to then is above it.
  readonly asked: readonly string[];
}

export interface DataWorld extends RemoveWorld {
  readonly given: GitWorld;
  // The clone of the person that the worktrees are of.
  readonly main: string;
  // Makes the worktree of a session, whose id begins with this letter. Git is as fluxd has it.
  readonly worktree: (letter?: string) => Promise<{ folder: string; branch: string }>;
  // What git has in that clone of the folders of its worktrees.
  readonly known: () => string[];
  // `fluxd remove --with-data`, with this said to its question: a yes if nothing else is given.
  readonly removeData: (
    answer?: () => boolean | Promise<boolean>,
    how?: Partial<ToRemove>,
  ) => Promise<RemovalWithData>;
}

// An installed fluxd with a box, whose sessions have worktrees of a repo with the real git.
export const dataWorld = async (installer: string): Promise<DataWorld> => {
  const world = await removeWorld(installer);
  const given = await gitWorld();
  const web = given.filled('team/web');
  const main = personsClone(given, web);
  const repos = given.open({ folder: world.data });
  const { session } = wanted('');
  return {
    ...world,
    given,
    main,
    worktree: (letter = 'd') =>
      repos.worktree(wanted(web.name, { session: letter + session.slice(1) })),
    known: () =>
      given
        .git(main, 'worktree', 'list', '--porcelain')
        .split('\n')
        .filter((line) => line.startsWith('worktree '))
        .map((line) => line.slice('worktree '.length)),
    removeData: async (answer = () => true, how = {}) => {
      const asked: string[] = [];
      const askForGood = async (question: string): Promise<boolean> => {
        asked.push(question);
        return answer();
      };
      const removal = await world.remove({
        env: { ...given.env },
        isWithData: true,
        askForGood,
        ...how,
      });
      return { ...removal, asked };
    },
  };
};
