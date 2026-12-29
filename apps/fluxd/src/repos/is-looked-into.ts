import { resolve } from 'node:path';

export interface ReposTop {
  // The folder that holds the repos.
  readonly top: string;
  readonly home: string;
  readonly platform?: NodeJS.Platform;
}

// A Mac asks the person before a program may look into some of these, and the others hold no code.
const privateOnMac = new Set([
  'Applications',
  'Desktop',
  'Documents',
  'Downloads',
  'Library',
  'Movies',
  'Music',
  'Pictures',
  'Public',
]);

const isMacHome = ({ top, home, platform = process.platform }: ReposTop): boolean =>
  platform === 'darwin' && resolve(top) === resolve(home);

// Whether repos are looked for in a folder of this name. `under` is given for one right below the top.
export const isLookedInto = (name: string, under: ReposTop | undefined): boolean =>
  !name.startsWith('.') &&
  name !== 'node_modules' &&
  !(under !== undefined && isMacHome(under) && privateOnMac.has(name));
