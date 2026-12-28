import { join } from 'node:path';

import type { SettingPlace, SignInPlace } from '../agent.ts';
import type { Box } from './box.ts';
import { claudeFolder } from './claude-folder.ts';
import { managedSettings } from './managed-settings.ts';
import { readSettings } from './read-settings.ts';

type Place = Required<Omit<SettingPlace, 'name'>>;

// The settings files Claude goes by, there or not, and what is in one of them.
export const settingsFiles = {
  all: async ({ folder, ...place }: SignInPlace, box: Box): Promise<readonly Place[]> => {
    const own = claudeFolder(place);
    const person = join(own, 'settings.json');
    const managed = await managedSettings.files(box.managed, own);
    return [
      { from: 'person', file: person },
      ...['settings.json', 'settings.local.json']
        .map((name) => ({ from: 'repo', file: join(folder, '.claude', name) }) as const)
        // The home folder's own settings are the person's.
        .filter(({ file }) => file !== person),
      ...managed.map((file) => ({ from: 'managed', file }) as const),
    ];
  },

  read: (
    { from, file }: Pick<Place, 'from' | 'file'>,
    box: Box,
  ): Promise<Readonly<Record<string, unknown>>> =>
    from === 'managed' ? managedSettings.read(file, box.managed) : readSettings(file),
};
