import { join } from 'node:path';

import type { SignInPlace } from '../agent.ts';
import { claudeFolder } from './claude-folder.ts';
import { readSettings } from './read-settings.ts';
import { record } from '../record.ts';
import { settingsText } from './settings-text.ts';

export interface PersonsOwn {
  // Of a variable. Their settings win over their environment, as they do for Claude.
  readonly variable: (name: string) => string | undefined;
  readonly setting: (name: string) => string | undefined;
}

// What the person has set themselves. The values can hold a password.
export const personsOwn = async (place: Omit<SignInPlace, 'folder'>): Promise<PersonsOwn> => {
  const settings = await readSettings(join(claudeFolder(place), 'settings.json'));
  const variables = record(settings['env']);
  return {
    variable: (name) => settingsText(variables[name]) ?? settingsText(place.env[name]),
    setting: (name) => settingsText(settings[name]),
  };
};
