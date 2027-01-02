import type { SessionParts } from '../src/session/session-parts.ts';
import { noRepos } from './no-repos.ts';

// Every worktree that is asked for is there at once, in this folder.
export const quickRepos = (folder: string): SessionParts['repos'] => ({
  list: noRepos.list,
  files: noRepos.files,
  check: () => Promise.resolve(),
  leaving: () => Promise.resolve({ why: 'It is in use.' }),
  isClean: () => Promise.resolve(true),
  isGone: () => false,
  forget: () => Promise.resolve(),
  finish: () => Promise.resolve(),
  worktree: ({ repo }) => Promise.resolve({ folder, repo, branch: 'flux-1', text: 'It is made.' }),
});
