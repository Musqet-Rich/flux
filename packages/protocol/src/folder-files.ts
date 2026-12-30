import { changedFiles } from './changed-files.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// The files in the folder of a session, those in the one that all sessions of a box share, and those
// that an agent gave the person: what `files.list` and `files.read` ask about, the rows of `files.list`
// and `files.sent`, and how much a box sends of each (2-messages-versions, 2.4).

// The folder of a session, or with `box` the one that this box shares with all its sessions. One of the
// two: a box that does not know the second refuses it, and never answers it from the first.
export type FolderAsked =
  | { session: string; box?: undefined }
  | { box: string; session?: undefined };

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

export interface SentRow {
  id: string;
  name: string;
  // In bytes, as it was then.
  size: number;
  note?: string | undefined;
  // When it was given.
  time: number;
  // The box that has it, which need not be the one that runs the session by now, and where it is in the
  // folder that this box shares. Without a path nobody has it any more: it is from before there was one.
  box?: string | undefined;
  path?: string | undefined;
  // What `files.read` said of it then. Another one since: it was changed.
  version?: string | undefined;
}

// The feature of a box that has such a folder.
const shared = 'shared-files';

// How much a box sends at most. A later one may send more, so these are no part of what makes a
// message well formed. Sizes in bytes of the file itself.
const limits: Readonly<Record<'names' | 'part' | 'file', number>> = {
  // Of one folder. The answer says so if there are more.
  names: 2000,
  // Of one `files.read`. As base64url it stays below the 256 KB of a part.
  part: 180_000,
  // In the folder of a session. A larger one is `too_much`. In the shared one there is no limit.
  file: 20 * 1_048_576,
};

const { isEither, isShape, isOneOf, isOptional, isText } = guards;

const isLeftOut = (value: unknown): value is undefined => value === undefined;

const isAsked: Guard<FolderAsked> = isEither(
  isShape<Extract<FolderAsked, { session: string }>>({ session: ids.isSession, box: isLeftOut }),
  isShape<Extract<FolderAsked, { box: string }>>({ box: ids.isMember, session: isLeftOut }),
);

const isFile: Guard<FolderFile> = isShape<FolderFile>({
  // Each byte of the longest name may be written as four letters.
  name: isText(4096),
  type: isOneOf(['folder', 'file', 'link', 'other']),
  size: isOptional(fields.isCount),
});

const isSent: Guard<SentRow> = isShape<SentRow>({
  id: ids.isRandom,
  name: fields.isName,
  size: fields.isCount,
  note: isOptional(fields.isName),
  time: fields.isTime,
  box: isOptional(ids.isMember),
  path: isOptional(changedFiles.isPath),
  version: isOptional(fields.isName),
});

export const folderFiles: {
  readonly shared: typeof shared;
  readonly limits: typeof limits;
  isAsked: typeof isAsked;
  isFile: typeof isFile;
  isSent: typeof isSent;
} = { shared, limits, isAsked, isFile, isSent };
