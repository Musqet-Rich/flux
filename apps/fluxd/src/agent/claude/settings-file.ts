import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface SettingsFile {
  readonly path: string;
  readonly remove: () => Promise<void>;
}

// A held proxy or address can carry a password, and every program on the box can read a command
// line. So the settings go in a file only this user can read, in the folder of `privateFolder`.
// Claude reads it once, at its start, and keeps to it after the file is gone: remove it as soon
// as Claude has answered.
export const settingsFile = async (settings: object, inside: string): Promise<SettingsFile> => {
  const folder = await mkdtemp(join(inside, 'start-'));
  const path = join(folder, 'settings.json');
  const remove = (): Promise<void> => rm(folder, { recursive: true, force: true });
  try {
    await writeFile(path, JSON.stringify(settings), { mode: 0o600 });
  } catch (error) {
    await remove();
    throw error;
  }
  return { path, remove };
};
