import { execFile } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { SettingsUnreadableError } from '../settings-unreadable-error.ts';
import { isMissing } from './is-missing.ts';
import type { ManagedPlaces } from './managed-places.ts';
import { parseJson } from './parse-json.ts';
import { readSettings } from './read-settings.ts';
import { record } from './record.ts';

type Settings = Readonly<Record<string, unknown>>;

// Only a missing one is nothing. For any other an organisation's key could pass unseen.
const unlessMissing = async <T>(path: string, look: Promise<T>): Promise<T | undefined> => {
  try {
    return await look;
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw new SettingsUnreadableError(path);
  }
};

const readPreferences = async (path: string, plutil: string): Promise<Settings> => {
  if (!(await unlessMissing(path, stat(path)))) return {};
  const text = await new Promise<string>((resolve) => {
    execFile(plutil, ['-convert', 'json', '-o', '-', path], { timeout: 10_000 }, (_, output) => {
      resolve(output);
    });
  });
  const settings = parseJson(text);
  if (typeof settings !== 'object') throw new SettingsUnreadableError(path);
  return record(settings);
};

// Settings of the organisation, which nothing Flux passes can outrank.
export const managedSettings = {
  // Every file that could hold some, there or not. `account` is the folder of `claudeFolder`,
  // where Claude keeps those its server gave it.
  files: async (places: ManagedPlaces, account: string): Promise<readonly string[]> => {
    const parts = join(places.folder, 'managed-settings.d');
    const names = (await unlessMissing(parts, readdir(parts))) ?? [];
    return [
      join(places.folder, 'managed-settings.json'),
      ...names
        .filter((name) => name.endsWith('.json') && !name.startsWith('.'))
        .toSorted()
        .map((name) => join(parts, name)),
      ...places.preferences,
      join(account, 'remote-settings.json'),
    ];
  },

  read: async (path: string, { plutil }: ManagedPlaces): Promise<Settings> => {
    if (path.endsWith('.plist')) return readPreferences(path, plutil);
    const all = await readSettings(path);
    // How the server's are kept is documented nowhere, so both likely forms are looked at.
    const inner = record(all['settings']);
    return { ...all, ...inner, env: { ...record(all['env']), ...record(inner['env']) } };
  },
};
