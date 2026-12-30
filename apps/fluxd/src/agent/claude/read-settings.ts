import { readFile } from 'node:fs/promises';

import { SettingsUnreadableError } from '../settings-unreadable-error.ts';
import { isMissing } from '../is-missing.ts';
import { parseJson } from '../parse-json.ts';
import { record } from '../record.ts';

const readText = async (path: string): Promise<string> => {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (isMissing(error)) return '';
    throw new SettingsUnreadableError(path);
  }
};

// One of Claude's settings files. Only a missing or empty one says nothing. For any other fluxd
// would act as if nothing was set in it, and turn the person's own proxy off.
export const readSettings = async (path: string): Promise<Readonly<Record<string, unknown>>> => {
  const text = await readText(path);
  if (text.trim() === '') return {};
  const settings = parseJson(text);
  if (typeof settings !== 'object') throw new SettingsUnreadableError(path);
  return record(settings);
};
