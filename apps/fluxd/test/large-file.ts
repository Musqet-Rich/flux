import type { Requests } from '@flux/protocol';
import { appendFileSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { CheckApp } from '../../../packages/pretend-fluxd/src/checks/check-app.ts';

type Part = Requests['files.read']['result'];

const megabyte = 1_048_576;
const size = 110 * megabyte;
const path = 'recording.mp4';

// Puts it into the shared folder of the box with this data folder, with nothing on the disk but its
// end: `end`.
const put = (data: string): string => {
  const file = join(data, 'files', path);
  writeFileSync(file, '');
  truncateSync(file, size - 3);
  appendFileSync(file, 'end');
  return file;
};

const partAt = async (app: CheckApp, box: string, from: number): Promise<Part> => {
  const [part] = await app.ask('files.read', { box, path, from });
  if (!part) throw new TypeError('no part');
  return part;
};

interface From {
  // The byte that is the first of this part.
  readonly after?: number;
  // Is called whenever one of four parts is there and the others are still in work.
  readonly during?: () => Promise<void>;
}

// All that comes after this part, with four asked for at once. Gives the last one.
const readOn = async (
  read: (from: number) => Promise<Part>,
  { data }: Part,
  { after = 0, during = async (): Promise<void> => {} }: From = {},
): Promise<Buffer> => {
  const step = Buffer.from(data, 'base64url').length;
  const wanted = [1, 2, 3, 4].map((at) => after + at * step).filter((at) => at < size);
  const parts = wanted.map((at) => read(at));
  await Promise.race(parts);
  await during();
  const last = (await Promise.all(parts)).at(-1);
  if (!last) throw new TypeError('there was nothing after it');
  const next = after + 4 * step;
  if (next + step >= size) return Buffer.from(last.data, 'base64url');
  return readOn(read, last, { after: next, during });
};

// A file far too large to be held in memory as a whole.
export const largeFile = { size, path, put, partAt, readOn };
