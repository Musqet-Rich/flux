import type { Machine } from './beside/thrown-away-mac.ts';

// systemd too knows one service of a name for each user, and not one for each test. So what changes the services of
// a user on Linux runs only on a machine of GitHub's, which is thrown away afterwards. Asked directly ahead of
// every such command. Throws on any other machine.
export const thrownAwayLinux = ({ platform, env }: Machine = process): void => {
  const isOne =
    platform === 'linux' &&
    env['GITHUB_ACTIONS'] === 'true' &&
    env['RUNNER_ENVIRONMENT'] === 'github-hosted';
  if (!isOne) {
    throw new TypeError(
      'this changes the services of the user, so it runs only on a Linux of GitHub',
    );
  }
};
