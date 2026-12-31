export interface Machine {
  readonly platform: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

// launchd knows one service of a name for each user, and not one for each test. So what changes the
// services of a user runs only on a Mac of GitHub's, which is thrown away afterwards. Asked directly
// ahead of every such command. Throws on any other machine.
export const thrownAwayMac = ({ platform, env }: Machine = process): void => {
  const isOne =
    platform === 'darwin' &&
    env['GITHUB_ACTIONS'] === 'true' &&
    env['RUNNER_ENVIRONMENT'] === 'github-hosted';
  if (!isOne) {
    throw new TypeError(
      'this changes the services of the user, so it runs only on a Mac of GitHub',
    );
  }
};
