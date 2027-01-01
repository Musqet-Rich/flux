import type { ReposTop } from './is-mac-home.ts';
import { isPrivateOnMac } from './is-private-on-mac.ts';

// Whether repos are looked for in a folder of this name, and whether an app is shown it where no repo
// says what to leave out. `under` is given for one right below the top.
export const isLookedInto = (name: string, under?: ReposTop): boolean =>
  !name.startsWith('.') &&
  name !== 'node_modules' &&
  !(under !== undefined && isPrivateOnMac(name, under));
