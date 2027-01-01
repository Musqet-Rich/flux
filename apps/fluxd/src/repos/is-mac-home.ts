import { resolve } from 'node:path';

export interface ReposTop {
  // The folder that holds the repos.
  readonly top: string;
  readonly home: string;
  readonly platform?: NodeJS.Platform;
}

// Whether the repos are looked for in the home folder of a Mac, which asks the person before a program may
// look into some of what is in there.
export const isMacHome = ({ top, home, platform = process.platform }: ReposTop): boolean =>
  platform === 'darwin' && resolve(top) === resolve(home);
