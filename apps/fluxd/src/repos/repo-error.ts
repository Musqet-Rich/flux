import type { ErrorCode } from '@flux/protocol';

// A repo or a worktree that cannot be had. Its text is for the person and goes into the log, so it
// never holds what git said: that can have a password or a token in it.
export class RepoError extends Error {
  // For an app that asked and waits.
  readonly code: ErrorCode;

  constructor(reason: string, code: ErrorCode = 'failed') {
    super(reason);
    this.name = 'RepoError';
    this.code = code;
  }
}
