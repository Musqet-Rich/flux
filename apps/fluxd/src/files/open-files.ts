import { tmpdir } from 'node:os';

import { inTurn } from '../repos/in-turn.ts';
import type { Git } from '../repos/open-git.ts';
import type { GivenFile } from './copy-in.ts';
import type { SessionFolder } from './in-folder.ts';
import type { FolderList } from './list-folder.ts';
import { listFolder } from './list-folder.ts';
import type { FileAsked, FilePart } from './read-file.ts';
import { readFile } from './read-file.ts';
import { sharedFolder } from './shared-folder.ts';
import { takeFile } from './take-file.ts';
import { whyNotRead } from './why-not-read.ts';

// The files in the folders of the sessions, and in the one that they share. All reject with RepoError.
export interface Files {
  // What is in a folder of it, or in the whole one.
  readonly list: (folder: string, named?: string) => Promise<FolderList>;
  readonly read: (folder: string, asked: FileAsked) => Promise<FilePart>;
  // One that the agent of a session gives the person, by the path that the agent says: into the shared
  // folder, if it is not there. Rejects with a DiskFullError as well. A copy ends as soon as `isWanted`
  // says no.
  readonly give: (folder: string, path: string, isWanted?: () => boolean) => Promise<GivenFile>;
  readonly shared: {
    readonly folder: string;
    readonly list: (named?: string) => Promise<FolderList>;
    readonly read: (asked: FileAsked) => Promise<FilePart>;
  };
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

// One list and one file at a time of each folder, however often an app asks. The shared folder is in the
// data folder.
export const openFiles = (
  git: Git,
  whereIs: (folder: string) => SessionFolder,
  data: string,
): Files => {
  const shared = sharedFolder(data);
  const [lists, files, given] = [inTurn(), inTurn(), inTurn()];
  const inShared = (): SessionFolder => {
    shared.ready();
    return { ...whereIs(shared.path), isOwn: false, isShared: true };
  };
  const list = (where: () => SessionFolder, folder: string, named?: string): Promise<FolderList> =>
    orWhy(lists(folder, async () => listFolder(git, where(), named, Date.now() + within)));
  const read = (where: () => SessionFolder, folder: string, asked: FileAsked): Promise<FilePart> =>
    orWhy(files(folder, async () => readFile(git, where(), asked, Date.now() + within)));
  return {
    list: (folder, named) => list(() => whereIs(folder), folder, named),
    read: (folder, asked) => read(() => whereIs(folder), folder, asked),
    give: (folder, path, isWanted) =>
      given(folder, () =>
        takeFile({ git, where: whereIs(folder), shared, temps, within, isWanted }, path),
      ),
    shared: {
      folder: shared.path,
      list: (named) => list(inShared, shared.path, named),
      read: (asked) => read(inShared, shared.path, asked),
    },
  };
};
