import type { Repo } from '@flux/protocol';

import type { FoundSession } from '../list/find-session.ts';
import { worktree } from './worktree.ts';

export interface Fact {
  name: string;
  // Missing if it is not known. Then the whole line is left out.
  value: string | undefined;
  isCode?: boolean;
}

const count = new Intl.NumberFormat('en-GB');
const tokens = (many: number): string => `${count.format(many)} tokens`;

const repoText = (repo: Repo): string | undefined => repo.remote ?? repo.folder ?? undefined;

const contextText = (now: number, compacted: number | null | undefined): string =>
  typeof compacted === 'number'
    ? `${tokens(now)}. It was ${tokens(compacted)} after it last made room.`
    : tokens(now);

// How it stands, with the reason if there is more to say than that.
const status = ({ stands, line }: FoundSession): string =>
  line.startsWith(stands) ? line : `${stands}. ${line}`;

// Where a session works and with how much in mind. `isAwake` is missing while that is not known.
const place = (
  { row: { state, repo: first }, box }: FoundSession,
  isAwake: boolean | undefined,
): readonly Fact[] => {
  const repo = state?.repo ?? first ?? undefined;
  const { branch, folder, context, contextCompacted } = state ?? {};
  const hasLost = worktree.isGone(state ?? undefined);
  return [
    { name: 'Box', value: box === undefined || isAwake !== false ? box : `${box}, asleep` },
    { name: 'Repo', value: repo === undefined ? 'None' : repoText(repo) },
    // In a repo it is a worktree of Flux, which the branch tells.
    { name: 'Folder', value: repo === undefined ? (folder ?? undefined) : undefined, isCode: true },
    { name: 'Branch', value: branch ?? undefined, isCode: true },
    { name: 'Worktree', value: hasLost ? 'None now. The next message makes one.' : undefined },
    {
      name: 'Context',
      value: typeof context === 'number' ? contextText(context, contextCompacted) : undefined,
    },
  ];
};

export const sessionFacts = { status, place };
