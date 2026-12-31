import { releaseVersion } from '../release/release-version.ts';
import { refuseSession } from '../service/refuse-session.ts';
import { StartError } from '../start-error.ts';
import { startOfProcess } from '../update/start-of-process.ts';
import type { ToInstallFluxd } from './to-install.ts';

// Refuses where and for whom fluxd is not installed.
export const refuseHere = ({ env, home, platform, uid, version }: ToInstallFluxd): void => {
  refuseSession(env);
  if (uid === 0) {
    throw new StartError(
      'fluxd is for one user, and not for root. Type the same line without sudo, as the user who is to have it.',
    );
  }
  if (platform !== 'darwin' && platform !== 'linux') {
    throw new StartError('fluxd runs on macOS and on Linux only.');
  }
  if (releaseVersion.read(version) === undefined) {
    throw new StartError('This installer is a development build, and installs nothing.');
  }
  // It becomes part of a list with a line for each path.
  if (!home.startsWith('/') || /\p{Cc}/u.test(home)) {
    throw new StartError('HOME is not a folder that fluxd can be installed in.');
  }
  if (startOfProcess(process.pid) === undefined) {
    throw new StartError(
      'The program "ps" does not work here, and fluxd needs it. Nothing was changed.',
    );
  }
};
