import { realpath } from 'node:fs/promises';
import { join } from 'node:path';

import type { SettingPlace, SignInPlace } from '../agent.ts';
import type { Box } from './box.ts';
import { claudeFolder } from './claude-folder.ts';
import { managedSettings } from './managed-settings.ts';
import { readSettings } from './read-settings.ts';
import { repoRoots } from './repo-roots.ts';
import { unlessMissing } from './unless-missing.ts';

type Place = Required<Omit<SettingPlace, 'name'>>;

// One file can be reached by two ways, as through a link. It is then told once, by the first.
const once = async (places: readonly Place[]): Promise<readonly Place[]> => {
  const real = await Promise.all(
    places.map(async ({ file }) => (await unlessMissing(file, realpath(file))) ?? file),
  );
  return places.filter((_, at) => real.indexOf(real[at] ?? '') === at);
};

// The settings files Claude goes by, there or not, and what is in one of them.
export const settingsFiles = {
  all: async ({ folder, ...place }: SignInPlace, box: Box): Promise<readonly Place[]> => {
    const own = claudeFolder(place);
    const local = 'settings.local.json';
    // The local file is also read where the repo begins, and in a worktree from the main
    // checkout. The repo's shared one only where Claude starts.
    const repo = [
      join(folder, '.claude', 'settings.json'),
      join(folder, '.claude', local),
      ...(await repoRoots(folder)).map((root) => join(root, '.claude', local)),
    ];
    const managed = await managedSettings.files(box.managed, own);
    const others = await once([
      // First, as the home folder's own settings are the person's.
      { from: 'person', file: join(own, 'settings.json') },
      ...repo.map((file) => ({ from: 'repo', file }) as const),
    ]);
    return [...others, ...managed.map((file) => ({ from: 'managed', file }) as const)];
  },

  // More than one when it can hold them in more than one form.
  read: async (
    { from, file }: Pick<Place, 'from' | 'file'>,
    box: Box,
  ): Promise<readonly Readonly<Record<string, unknown>>[]> =>
    from === 'managed' ? managedSettings.read(file, box.managed) : [await readSettings(file)],
};
