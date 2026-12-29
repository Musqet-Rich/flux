import { errorCode } from '../error-code.ts';
import { RepoError } from './repo-error.ts';

// Why a session got no worktree, for the person and the log. Only what Flux says itself: what a
// system says can have a name or an address in it.
export const whyNoWorktree = (error: unknown): string =>
  error instanceof RepoError
    ? error.message
    : `Something went wrong on this box that Flux does not know (${errorCode(error) ?? 'no code'}).`;
