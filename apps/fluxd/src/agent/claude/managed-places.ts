import { userInfo } from 'node:os';
import { join } from 'node:path';

// Where an organisation puts settings that outrank everyone's, as Claude Code's documentation
// names the places. Only read, never written.
export interface ManagedPlaces {
  // Holds `managed-settings.json` and the folder `managed-settings.d`.
  readonly folder: string;
  // Preference files of macOS that hold the same settings.
  readonly preferences: readonly string[];
  // The program of macOS that reads those.
  readonly plutil: string;
}

const preferences = '/Library/Managed Preferences';
const file = 'com.anthropic.claudecode.plist';

export const managedPlaces = (platform: NodeJS.Platform = process.platform): ManagedPlaces => {
  const plutil = '/usr/bin/plutil';
  if (platform !== 'darwin') return { folder: '/etc/claude-code', preferences: [], plutil };
  return {
    folder: '/Library/Application Support/ClaudeCode',
    preferences: [join(preferences, userInfo().username, file), join(preferences, file)],
    plutil,
  };
};
