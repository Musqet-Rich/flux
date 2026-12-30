// How git is started to look at the files of a session and change nothing. The folder may be inside a
// repo. git may not go anywhere for what is not here, nor wait for a lock or take one that the agent
// needs.
export const lookOnly: {
  readonly args: readonly string[];
  readonly mark: Readonly<Record<string, string>>;
} = {
  args: ['--no-optional-locks', '--no-pager'],
  mark: { GIT_CEILING_DIRECTORIES: '', GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1' },
};
