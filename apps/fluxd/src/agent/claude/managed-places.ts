import { userInfo } from 'node:os';
import { join } from 'node:path';

// Where an organisation puts settings that outrank everyone's, as Claude Code's documentation
// names the places. Only read, never written.
export interface ManagedPlaces {
  // Each holds `managed-settings.json` and the folder `managed-settings.d`.
  readonly folders: readonly string[];
  // Preference files of macOS that hold the same settings.
  readonly preferences: readonly string[];
  // The program of macOS that reads those.
  readonly plutil: string;
  // How long that program may take.
  readonly withinMs: number;
}

const preferences = '/Library/Managed Preferences';
const file = 'com.anthropic.claudecode.plist';

export const managedPlaces = (platform: NodeJS.Platform = process.platform): ManagedPlaces => {
  const reader = { plutil: '/usr/bin/plutil', withinMs: 10_000 };
  if (platform !== 'darwin') {
    // Linux inside Windows can be told to go by the settings of Windows as well. Those in its
    // registry are not looked at.
    const folders = ['/etc/claude-code', '/mnt/c/Program Files/ClaudeCode'];
    return { folders, preferences: [], ...reader };
  }
  return {
    folders: ['/Library/Application Support/ClaudeCode'],
    preferences: [join(preferences, userInfo().username, file), join(preferences, file)],
    ...reader,
  };
};
