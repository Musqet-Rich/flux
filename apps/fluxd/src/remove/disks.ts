import { lstatSync } from 'node:fs';
import { dirname } from 'node:path';

const diskOf = (path: string): bigint => lstatSync(path, { bigint: true }).dev;

// Whether this folder, by its real path, is where a disk is mounted.
const isMount = (folder: string): boolean => diskOf(folder) !== diskOf(dirname(folder));

export const disks = { of: diskOf, isMount } as const;
