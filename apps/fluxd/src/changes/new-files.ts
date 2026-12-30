import type { ChangedFile } from '@flux/protocol';
import { constants } from 'node:fs';
import { lstat, open, readlink, realpath } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { PathBytes } from './path-text.ts';
import type { Row } from './read-rows.ts';

export interface NewFile extends Pick<ChangedFile, 'type'> {
  // Byte by byte, like a path. Of a link, where it points.
  readonly data: string;
  readonly isCut: boolean;
}

// What git does not know yet and does not ignore.
const args: readonly string[] = ['ls-files', '--others', '--exclude-standard', '-z'];

const names = (said: string): Row[] =>
  said
    .split('\0')
    .slice(0, -1)
    .map((name) =>
      // Only of a repo in the repo it gives the folder and not each file.
      name.endsWith('/')
        ? { path: name.slice(0, -1), kind: 'added', type: 'repo' }
        : { path: name, kind: 'added' },
    );

// Not one that was put in the place of a file meanwhile: neither a link, nor a pipe that never ends.
const asFile = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

const startOf = async (path: Buffer, most: number): Promise<NewFile | undefined> => {
  const file = await open(path, asFile);
  try {
    if (!(await file.stat()).isFile()) return undefined;
    const stream = file.createReadStream({ encoding: 'latin1', end: most, autoClose: false });
    let data = '';
    for await (const chunk of stream) data += String(chunk);
    return { data: data.slice(0, most), isCut: data.length > most };
  } finally {
    await file.close();
  }
};

// A file that git does not know yet, up to so many bytes. Nothing if it is gone, or is behind a link
// that leads out of the folder.
const read = async (
  folder: string,
  path: PathBytes,
  most: number,
): Promise<NewFile | undefined> => {
  const whole = Buffer.concat([Buffer.from(`${folder}/`), Buffer.from(path, 'latin1')]);
  try {
    const above = Buffer.from(dirname(whole.toString('latin1')), 'latin1');
    const [real, top] = await Promise.all([realpath(above, 'latin1'), realpath(folder, 'latin1')]);
    if (real !== top && !real.startsWith(`${top}/`)) return undefined;
    const found = await lstat(whole);
    if (found.isDirectory()) return { type: 'repo', data: '', isCut: false };
    if (found.isSymbolicLink()) {
      return { type: 'link', data: await readlink(whole, 'latin1'), isCut: false };
    }
    return await startOf(whole, most);
  } catch {
    return undefined;
  }
};

export const newFiles: { readonly args: typeof args; names: typeof names; read: typeof read } = {
  args,
  names,
  read,
};
