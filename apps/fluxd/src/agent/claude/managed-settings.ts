import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { SettingsUnreadableError } from '../settings-unreadable-error.ts';
import { askProgram } from '../ask-program.ts';
import type { ManagedPlaces } from './managed-places.ts';
import { parseJson } from '../parse-json.ts';
import { readSettings } from './read-settings.ts';
import { record } from '../record.ts';
import { unlessMissing } from './unless-missing.ts';

type Settings = Readonly<Record<string, unknown>>;

const fromServer = 'remote-settings.json';

const readPreferences = async (path: string, places: ManagedPlaces): Promise<Settings> => {
  if (!(await unlessMissing(path, stat(path)))) return {};
  const { plutil, withinMs } = places;
  const args = ['-convert', 'json', '-o', '-', path];
  const { output } = await askProgram(plutil, args, { withinMs });
  const settings = parseJson(output);
  if (typeof settings !== 'object') throw new SettingsUnreadableError(path);
  return record(settings);
};

const filesIn = async (folder: string): Promise<readonly string[]> => {
  const parts = join(folder, 'managed-settings.d');
  const names = (await unlessMissing(parts, readdir(parts))) ?? [];
  return [
    join(folder, 'managed-settings.json'),
    ...names
      .filter((name) => name.endsWith('.json') && !name.startsWith('.'))
      .toSorted()
      .map((name) => join(parts, name)),
  ];
};

// Settings of the organisation, which nothing Flux passes can outrank.
export const managedSettings = {
  // Every file that could hold some, there or not. `account` is the folder of `claudeFolder`,
  // where Claude keeps those its server gave it.
  files: async (places: ManagedPlaces, account: string): Promise<readonly string[]> => {
    const files = await Promise.all(places.folders.map((folder) => filesIn(folder)));
    return [...files.flat(), ...places.preferences, join(account, fromServer)];
  },

  // How the server's are kept is documented nowhere, so both likely forms are looked at, each by
  // itself: what is empty in one must not hide what is set in the other.
  read: async (path: string, places: ManagedPlaces): Promise<readonly Settings[]> => {
    if (path.endsWith('.plist')) return [await readPreferences(path, places)];
    const settings = await readSettings(path);
    return basename(path) === fromServer ? [settings, record(settings['settings'])] : [settings];
  },
};
