// A repo or a worktree that cannot be had. Its text is for the person and goes into the log, so it
// never holds what git said: that can have a password or a token in it.
export class RepoError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'RepoError';
  }
}
