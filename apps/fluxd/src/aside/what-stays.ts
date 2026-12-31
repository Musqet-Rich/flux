import { existsSync, lstatSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { installedMark } from '../installed-mark.ts';
import { outputFile } from '../service/output-file.ts';

// What of a data folder belongs to its box, and what stays when that is set aside (ADR 0069).

// The repos point to the worktrees by path, and the shared files are the person's.
const kept = new Set(['worktrees', 'files']);

// What a system or its file manager leaves in any folder.
const ofTheSystem = new Set([
  '.DS_Store',
  '.Spotlight-V100',
  '.TemporaryItems',
  '.Trashes',
  '.fseventsd',
  '.localized',
  'lost+found',
]);

// Of the fluxd that has the folder, whichever box is in it, of `moving.ts`, what the service has printed,
// and what is left of a number of the format that was not written to its end.
const ofNoBox = new Set([
  'fluxd.lock',
  'fluxd.lock-journal',
  'moving',
  'moving.new',
  'data-format.new',
  outputFile.name,
  outputFile.beforeName,
  ...installedMark.names,
]);

const isKept = (folder: string, name: string): boolean =>
  kept.has(name) && lstatSync(join(folder, name)).isDirectory();

// The names of all that goes when the box is set aside, and comes when it is put back.
const ofBox = (folder: string): string[] =>
  readdirSync(folder).filter(
    (name) => !kept.has(name) && !ofTheSystem.has(name) && !ofNoBox.has(name),
  );

// Whether there is more of a box than the number of its format, which is the first thing a start writes.
const hasBox = (folder: string): boolean => ofBox(folder).some((name) => name !== 'data-format');

const hasKey = (folder: string): boolean => existsSync(join(folder, 'key'));

// One that leads to a folder, as somebody may have the worktrees on another disk.
const isKeptLink = (folder: string, name: string): boolean =>
  kept.has(name) && statSync(join(folder, name), { throwIfNoEntry: false })?.isDirectory() === true;

export const whatStays: {
  isOfTheSystem: (name: string) => boolean;
  isKept: typeof isKept;
  isKeptLink: typeof isKeptLink;
  hasKey: typeof hasKey;
  ofBox: typeof ofBox;
  hasBox: typeof hasBox;
} = { isOfTheSystem: (name) => ofTheSystem.has(name), isKept, isKeptLink, hasKey, ofBox, hasBox };
