import type { FolderFile, Requests } from '@flux/protocol';
import { folderFiles } from '@flux/protocol';

import { sizeText } from '../files/size-text.ts';

type Folder = Requests['files.list']['result'];

// What stands beside the name of one in a folder.
const about = ({ type, size }: FolderFile): string => {
  if (type === 'folder') return 'Folder';
  if (type === 'link') return 'A link, which is not followed';
  return type === 'other' ? 'Not a file' : size === undefined ? '' : sizeText(size);
};

const folderLimits = ({ files, cut }: Folder): string | undefined =>
  cut === true
    ? `There is more in this folder than the ${String(files.length)} shown here.`
    : undefined;

// Why one is not even asked for, if its size is known.
const tooLarge = (size: number | undefined, isShared: boolean): string | undefined => {
  const most = folderFiles.limits.file;
  if (size === undefined || size <= most) return undefined;
  const what = `This file has ${sizeText(size)}, and Flux shows at most ${sizeText(most)}.`;
  return isShared ? `${what} It can be downloaded.` : what;
};

const howMuch = ({ has, size }: { has: number; size: number }): string | undefined =>
  has < size ? `The first ${sizeText(has)} of ${sizeText(size)}.` : undefined;

// Of one that the agent gave the person.
const gone = 'This file is no longer there.';
const changed = 'It was changed since it was given to you. This is how it is now.';

export const filesText: {
  readonly gone: string;
  readonly changed: string;
  about: typeof about;
  folderLimits: typeof folderLimits;
  tooLarge: typeof tooLarge;
  howMuch: typeof howMuch;
} = { gone, changed, about, folderLimits, tooLarge, howMuch };
