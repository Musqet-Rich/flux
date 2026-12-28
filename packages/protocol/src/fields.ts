import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// Parts that several bodies and messages share.

// A place in a log.
export interface Place {
  log: string;
  seq: number;
}

// A repo is named the same on every box: by the host and path of its remote, such as
// `example.com/team/web`, or by box and folder if it has none (4-session-life, 2.1). Whoever
// writes a remote has taken off everything else, a password or token above all.
//
// A writer that changes from one form to the other writes the fields of the old one as `null`, or
// `carryOver` keeps them and the value names two repos, which nobody accepts.
export type Repo =
  | { remote: string; box?: null | undefined; folder?: null | undefined }
  | { box: string; folder: string; remote?: null | undefined };

// A file with a message. The file itself is a detail and stays outside the log.
export interface Attachment {
  id: string;
  name: string;
  // Empty or missing if the browser does not know it.
  mime?: string | null | undefined;
  size: number;
}

const { isShape, isWhole, isText, isEither, isMaybe, isList, isOneOf } = guards;

// UTC milliseconds, up to the last moment a `Date` can hold.
const isTime = isWhole(0, 8.64e15);
const isCount = isWhole(0);
const isName = isText(300);
const isFolder = isText(4096);
// Text of a message. The size of the entry or message around it is its limit.
const isWords = guards.isString;

const isNone = isMaybe((value): value is null => value === null);

const isPlace = isShape<Place>({ log: ids.isLog, seq: isWhole(1) });
const isRepo: Guard<Repo> = isEither(
  isShape<Extract<Repo, { remote: string }>>({
    remote: isText(1000),
    box: isNone,
    folder: isNone,
  }),
  isShape<Extract<Repo, { box: string }>>({
    box: ids.isMember,
    folder: isFolder,
    remote: isNone,
  }),
);
const isAttachments: Guard<Attachment[] | null | undefined> = isMaybe(
  isList(
    isShape<Attachment>({
      id: ids.isRandom,
      name: isName,
      mime: isMaybe(isEither(isOneOf(['']), isName)),
      size: isCount,
    }),
  ),
);
// Logs, and the highest number of each that somebody holds.
const isHeld: Guard<Record<string, number>> = (value): value is Record<string, number> =>
  guards.isRecord(value) &&
  Object.entries(value).every(([log, last]) => ids.isLog(log) && isCount(last));

export const fields: {
  isTime: Guard<number>;
  isCount: Guard<number>;
  isName: Guard<string>;
  isFolder: Guard<string>;
  isWords: Guard<string>;
  isPlace: Guard<Place>;
  isRepo: Guard<Repo>;
  isAttachments: Guard<Attachment[] | null | undefined>;
  isHeld: Guard<Record<string, number>>;
} = {
  isTime,
  isCount,
  isName,
  isFolder,
  isWords,
  isPlace,
  isRepo,
  isAttachments,
  isHeld,
};
