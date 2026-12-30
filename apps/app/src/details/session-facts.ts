import type { Repo } from '@flux/protocol';

import type { FoundSession } from '../list/find-session.ts';
import { worktree } from './worktree.ts';

export interface Fact {
  name: string;
  // Missing if it is not known. Then the whole line is left out.
  value: string | undefined;
  isCode?: boolean;
  // Opens what it names.
  go?: () => void;
}

const repoText = (repo: Repo): string | undefined => repo.remote ?? repo.folder ?? undefined;

// How it stands, with the reason if there is more to say than that.
const status = ({ stands, line }: FoundSession): string =>
  line.startsWith(stands) ? line : `${stands}. ${line}`;

// Where a session works. `isAwake` is missing while that is not known.
const place = (
  { row: { state, repo: first }, box }: FoundSession,
  isAwake: boolean | undefined,
): readonly Fact[] => {
  const repo = state?.repo ?? first ?? undefined;
  const { branch, folder } = state ?? {};
  const hasLost = worktree.isGone(state ?? undefined);
  return [
    { name: 'Box', value: box === undefined || isAwake !== false ? box : `${box}, asleep` },
    // In a repo it is a worktree of Flux, which the branch tells. Without one it is all there is to say.
    repo === undefined && typeof folder === 'string'
      ? { name: 'Folder', value: folder, isCode: true }
      : { name: 'Repo', value: repo === undefined ? 'None' : repoText(repo) },
    { name: 'Branch', value: branch ?? undefined, isCode: true },
    { name: 'Worktree', value: hasLost ? 'None now. The next message makes one.' : undefined },
  ];
};

export const sessionFacts = { status, place };
