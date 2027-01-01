import { isMacHome, type ReposTop } from './is-mac-home.ts';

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

// Whether a Mac has this folder right below the top for something private.
export const isPrivateOnMac = (name: string, top: ReposTop): boolean =>
  isMacHome(top) && privateOnMac.has(name.toUpperCase());
