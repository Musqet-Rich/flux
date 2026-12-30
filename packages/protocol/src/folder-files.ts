import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';

// The files in the folder of a session: the rows of `files.list`, and how much a box sends of each
// (2-messages-versions, 2.4).

export interface FolderFile {
  // Without the folder it is in. If it is not UTF-8, each byte that is not plain ASCII is written as
  // `\xE9`. The app puts it behind the path of the folder, with `/` between, and sends that back.
  name: string;
  // A link is never followed, so it cannot be opened, and what it points to is not said. `other` is
  // what is no file at all, such as a pipe or a device.
  type: 'folder' | 'file' | 'link' | 'other';
  // In bytes, of a file only.
  size?: number | undefined;
}

// How much a box sends at most. A later one may send more, so these are no part of what makes a
// message well formed. Sizes in bytes of the file itself.
const limits: Readonly<Record<'names' | 'part' | 'file', number>> = {
  // Of one folder. The answer says so if there are more.
  names: 2000,
  // Of one `files.read`. As base64url it stays below the 256 KB of a part.
  part: 180_000,
  // The same as of an attachment. A larger one is `too_much`.
  file: 20 * 1_048_576,
};

const { isShape, isOneOf, isOptional, isText } = guards;

const isFile: Guard<FolderFile> = isShape<FolderFile>({
  // Each byte of the longest name may be written as four letters.
  name: isText(4096),
  type: isOneOf(['folder', 'file', 'link', 'other']),
  size: isOptional(fields.isCount),
});

export const folderFiles: { readonly limits: typeof limits; isFile: typeof isFile } = {
  limits,
  isFile,
};
