import { attachmentLimits } from '@flux/protocol';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import { syncFolder } from '../sync-folder.ts';
import { kindOfFile } from './kind-of-file.ts';
import { type About, readAbout } from './read-about.ts';

export interface Stored extends About {
  // How much of it is here.
  readonly has: number;
  // When the last of it came.
  readonly at: number;
  // Of the file, once it is whole.
  readonly path?: string;
}

// On the disk each has a folder of its own: `about.json`, and `part` until it is whole, then `file`.
// That folder is named by Flux, never after anything that came with the file, and not after its id
// either: two ids can differ in capitals only, and many disks take those for one name.
const nameOf = (id: string): string => createHash('sha256').update(id).digest('hex');
const isOurs = /^[0-9a-f]{64}$/u;

// Agents go by the ending of a name. So a file has one if its content says what it is.
const endings: Partial<Record<string, string>> = {
  png: '.png',
  jpeg: '.jpg',
  gif: '.gif',
  webp: '.webp',
  heic: '.heic',
  avif: '.avif',
  bmp: '.bmp',
  tiff: '.tiff',
  pdf: '.pdf',
};
const longestStart = 64;

const noRoom = new Set(['ENOSPC', 'EDQUOT']);

// What there is no room for is taken back.
const writeAt = (path: string, from: number, data: Buffer): void => {
  const open = openSync(path, from === 0 ? 'w' : 'r+', 0o600);
  try {
    let done = 0;
    while (done < data.length) {
      done += writeSync(open, data, done, data.length - done, from + done);
    }
    // Or, if the power failed, the file could be as long as it is said to be and hold nothing.
    fsyncSync(open);
  } catch (error) {
    ftruncateSync(open, from);
    throw noRoom.has(errorCode(error) ?? '') ? new DiskFullError(error) : error;
  } finally {
    closeSync(open);
  }
};

const readAt = (open: number, from: number, most: number): Buffer => {
  const bytes = Buffer.alloc(most);
  return bytes.subarray(0, readSync(open, bytes, 0, most, from));
};

const read = (path: string, from: number, most: number): Buffer => {
  const open = openSync(path, 'r');
  try {
    return readAt(open, from, most);
  } finally {
    closeSync(open);
  }
};

// Neither through a link, nor from a pipe that never ends.
const asFile = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

// For an app. Agents run as the same user, and one could put a link to a key in the place of a file.
// So it is looked at each time, and nothing is given unless it is the file that came.
const readStored = (path: string, size: number, from: number): Buffer | undefined => {
  let open: number;
  try {
    open = openSync(path, asFile);
  } catch (error) {
    if (errorCode(error) === 'ELOOP') return undefined;
    throw error;
  }
  try {
    const stats = fstatSync(open);
    const isIt = stats.isFile() && stats.size === size && size <= attachmentLimits.file;
    return isIt ? readAt(open, from, attachmentLimits.part) : undefined;
  } finally {
    closeSync(open);
  }
};

const write = (folder: string, { id, size, by, sessions }: About): void => {
  const path = join(folder, 'about.json');
  writeAt(`${path}.new`, 0, Buffer.from(JSON.stringify({ id, size, by, sessions })));
  renameSync(`${path}.new`, path);
  syncFolder(folder);
};

// The last of it has come. An agent may read it, and not change it.
const finish = (folder: string): string => {
  const part = join(folder, 'part');
  const { kind } = kindOfFile(read(part, 0, longestStart));
  const path = join(folder, `file${endings[kind] ?? ''}`);
  chmodSync(part, 0o400);
  renameSync(part, path);
  syncFolder(folder);
  return path;
};

const load = (folder: string): Stored | undefined => {
  const names = readdirSync(folder);
  if (!names.includes('about.json')) return undefined;
  const about = readAbout(readFileSync(join(folder, 'about.json'), 'utf8'));
  if (about === undefined) return undefined;
  const file = names.find((name) => name === 'file' || name.startsWith('file.'));
  const name = file ?? names.find((one) => one === 'part');
  if (name === undefined) return { ...about, has: 0, at: statSync(folder).mtimeMs };
  const { size: has, mtimeMs: at } = statSync(join(folder, name));
  if (file === undefined && has < about.size) return { ...about, has, at };
  // Neither can be, unless somebody changed it.
  if (has !== about.size) return undefined;
  // It was not named yet when fluxd was ended.
  return { ...about, has, at, path: file === undefined ? finish(folder) : join(folder, file) };
};

const remove = (path: string): void => {
  rmSync(path, { recursive: true, force: true });
};

export interface AttachmentFiles {
  // All that is here. What cannot be read is removed: it has no use, and nobody could ask for it.
  readonly load: () => Stored[];
  readonly write: (about: About) => void;
  // Gives the path of the file if this was the last of it.
  readonly add: (about: About, from: number, data: Buffer) => string | undefined;
  // A part of a whole one of this size. Nothing if something else is in its place.
  readonly read: typeof readStored;
  readonly remove: (id: string) => void;
}

// The files that came with messages, on the disk. Only the user that fluxd runs as can read them.
export const attachmentFiles = (folder: string): AttachmentFiles => {
  const placeOf = (id: string): string => join(folder, nameOf(id));
  const made = (id: string): string => {
    mkdirSync(placeOf(id), { recursive: true, mode: 0o700 });
    return placeOf(id);
  };
  return {
    load: () => {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const places = readdirSync(folder).filter((name) => isOurs.test(name));
      return places.flatMap((name) => {
        const place = join(folder, name);
        const stored = load(place);
        if (stored === undefined || nameOf(stored.id) !== name) {
          remove(place);
          return [];
        }
        return [stored];
      });
    },
    write: (about) => {
      write(made(about.id), about);
    },
    add: (about, from, data) => {
      const place = placeOf(about.id);
      writeAt(join(place, 'part'), from, data);
      return from + data.length === about.size ? finish(place) : undefined;
    },
    read: readStored,
    remove: (id) => {
      remove(placeOf(id));
    },
  };
};
