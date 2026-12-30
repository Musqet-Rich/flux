import { resolve } from 'node:path';

export interface ReposTop {
  // The folder that holds the repos.
  readonly top: string;
  readonly home: string;
  readonly platform?: NodeJS.Platform;
}

// A Mac asks the person before a program may look into some of these, and the others hold no code.
// Its disk takes them in any capitals.
const privateOnMac = new Set([
  'APPLICATIONS',
  'DESKTOP',
  'DOCUMENTS',
  'DOWNLOADS',
  'LIBRARY',
  'MOVIES',
  'MUSIC',
  'PICTURES',
  'PUBLIC',
]);

const isMacHome = ({ top, home, platform = process.platform }: ReposTop): boolean =>
  platform === 'darwin' && resolve(top) === resolve(home);

// Whether repos are looked for in a folder of this name, and whether an app is shown it where no repo
// says what to leave out. `under` is given for one right below the top.
export const isLookedInto = (name: string, under: ReposTop | undefined): boolean =>
  !name.startsWith('.') &&
  name !== 'node_modules' &&
  !(under !== undefined && isMacHome(under) && privateOnMac.has(name.toUpperCase()));
