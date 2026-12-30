import { tmpdir } from 'node:os';

import { inTurn } from '../repos/in-turn.ts';
import type { Git } from '../repos/open-git.ts';
import type { SessionFolder } from './in-folder.ts';
import type { FolderList } from './list-folder.ts';
import { listFolder } from './list-folder.ts';
import type { FileAsked, FilePart } from './read-file.ts';
import { readFile } from './read-file.ts';
import type { TakenFile } from './take-file.ts';
import { takeFile } from './take-file.ts';
import { whyNotRead } from './why-not-read.ts';

// The files in the folders of the sessions. Nothing is kept, and nothing written. All reject with
// RepoError.
export interface Files {
  // What is in a folder of it, or in the whole one.
  readonly list: (folder: string, named?: string) => Promise<FolderList>;
  readonly read: (folder: string, asked: FileAsked) => Promise<FilePart>;
  // All of a file that its agent gives the person, by the path that the agent says.
  readonly take: (folder: string, path: string) => Promise<TakenFile>;
}

// Where agents put what is for the moment.
const temps = [tmpdir(), '/tmp'];

// For git. An app waits 15 seconds for an answer.
const within = 12_000;

const orWhy = async <T>(step: Promise<T>): Promise<T> => {
  try {
    return await step;
  } catch (error) {
    throw whyNotRead(error);
  }
};

// One list and one file at a time of each session, however often an app asks.
export const openFiles = (git: Git, whereIs: (folder: string) => SessionFolder): Files => {
  const [lists, files, taken] = [inTurn(), inTurn(), inTurn()];
  return {
    list: (folder, named) =>
      orWhy(lists(folder, () => listFolder(git, whereIs(folder), named, Date.now() + within))),
    read: (folder, asked) =>
      orWhy(files(folder, () => readFile(git, whereIs(folder), asked, Date.now() + within))),
    take: (folder, path) => taken(folder, () => takeFile(whereIs(folder), temps, path)),
  };
};
