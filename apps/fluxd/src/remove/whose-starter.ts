import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { installList } from '../install/install-list.ts';
import type { Places } from '../install/places-in.ts';

const hashOf = (path: string): string | undefined => {
  if (lstatSync(path, { throwIfNoEntry: false })?.isFile() !== true) return undefined;
  return createHash('sha256').update(readFileSync(path)).digest('hex');
};

const hashesIn = (versions: string): (string | undefined)[] =>
  lstatSync(versions, { throwIfNoEntry: false })?.isDirectory() === true
    ? readdirSync(versions, { withFileTypes: true })
        .filter((one) => one.isDirectory())
        .map((one) => hashOf(join(versions, one.name, 'starter.sh')))
    : [];

// Whether the starter is as an installer put it there: the list has its hash, or a version that is still there
// has the same one. A list without any hash of one says nothing of it, so then nobody knows.
export const whoseStarter = ({ starter, versions, list }: Places): 'ours' | 'other' | 'unknown' => {
  const hash = hashOf(starter);
  if (hash === undefined) return 'other';
  const lines = installList.read(list) ?? [];
  if (lines.includes(`starter ${hash}`) || hashesIn(versions).includes(hash)) return 'ours';
  return lines.some((line) => line.startsWith('starter ')) ? 'other' : 'unknown';
};
