import { rcFormat } from '@flux/protocol';

import { asideFolders } from './aside/aside-folders.ts';
import { dataFormat } from './aside/data-format.ts';
import { isOurFolder } from './is-our-folder.ts';
import { StartError } from './start-error.ts';
import { wentBack } from './update/went-back.ts';

// What a later version left may look like nothing that this one knows. After going back the box from before
// is put back in its place (`match-format.ts`).
const isLater = (path: string): boolean =>
  wentBack() !== undefined &&
  (dataFormat.read(path) ?? dataFormat.left(path) ?? rcFormat) > rcFormat;

// A folder with other things in it is somebody else's, such as a home folder given by mistake, or
// it is ours and has lost what says who this box is. Neither is a place to begin as a new box. `isForBack`:
// a box is to be put back into it, and if there is one, what is in the folder now is set aside.
export const refuseOthers = (path: string, isForBack: boolean): void => {
  if (isOurFolder(path)) return;
  const all = asideFolders.all(path).map((one) => one.path);
  if (all.length > 0 && (isForBack || isLater(path))) return;
  const what = `${path} has other files in it, but no key and no member list of a box.`;
  throw new StartError(
    all.length === 0
      ? `${what} If it is this box's data folder, put both back from a backup. If not, set FLUXD_DATA to an empty folder.`
      : `${what} Data that was set aside from it is in ${all.join(' and in ')}. \`fluxd data back\` puts the last box back and sets aside what is there now.`,
  );
};
