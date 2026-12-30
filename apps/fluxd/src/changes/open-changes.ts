import type { Git } from '../repos/open-git.ts';
import { inTurn } from '../repos/in-turn.ts';
import type { ChangeList } from './list-changes.ts';
import { listChanges } from './list-changes.ts';
import { type Look, type LookOptions, lookInto } from './look-into.ts';
import type { Change, ChangeAsked } from './show-change.ts';
import { showChange } from './show-change.ts';

type Where = Pick<LookOptions, 'folder' | 'isOwn'>;

// What the agents have changed in their folders. Nothing is kept, and nothing written. Both reject
// with RepoError.
export interface Changes {
  // Since its branch left the default one if the folder was made for the session, or else what is not
  // committed.
  readonly list: (folder: string) => Promise<ChangeList>;
  readonly file: (folder: string, asked: ChangeAsked) => Promise<Change>;
}

// An app waits 15 seconds for an answer.
const within = 12_000;

// One list and one file at a time of each folder, however often an app asks.
export const openChanges = (git: Git, whereIs: (folder: string) => Where): Changes => {
  const [lists, files] = [inTurn(), inTurn()];
  const look = (folder: string): Promise<Look> => lookInto(git, { ...whereIs(folder), within });
  return {
    list: (folder) => lists(folder, async () => listChanges(await look(folder))),
    file: (folder, asked) => files(folder, async () => showChange(await look(folder), asked)),
  };
};
