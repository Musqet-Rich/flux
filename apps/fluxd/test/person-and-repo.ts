import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { tempFolder } from './temp-folder.ts';

export interface PersonAndRepo {
  // Where the session runs.
  readonly folder: string;
  // The person's home, for `HOME`.
  readonly home: string;
  readonly personFile: string;
  readonly repoFile: string;
  readonly localFile: string;
}

export interface TheirSettings {
  readonly person?: object | string;
  readonly repo?: object | string;
  readonly local?: object | string;
}

const put = async (path: string, content: object | string | undefined): Promise<void> => {
  if (content === undefined) return;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content));
};

// A made-up home folder and a repo, each with its settings files for Claude.
export const personAndRepo = async (settings: TheirSettings = {}): Promise<PersonAndRepo> => {
  const [home, folder] = [await tempFolder(), await tempFolder()];
  const files = {
    person: join(home, '.claude', 'settings.json'),
    repo: join(folder, '.claude', 'settings.json'),
    local: join(folder, '.claude', 'settings.local.json'),
  };
  await put(files.person, settings.person);
  await put(files.repo, settings.repo);
  await put(files.local, settings.local);
  return { home, folder, personFile: files.person, repoFile: files.repo, localFile: files.local };
};
