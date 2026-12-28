import { expect, test } from 'vitest';

import { managedPlaces } from './managed-places.ts';

test('the places are those of the system', () => {
  expect(managedPlaces('linux')).toMatchObject({
    folders: ['/etc/claude-code', '/mnt/c/Program Files/ClaudeCode'],
    preferences: [],
  });
  const mac = managedPlaces('darwin');
  expect(mac.folders).toEqual(['/Library/Application Support/ClaudeCode']);
  expect(mac.preferences).toEqual([
    expect.stringMatching(
      /^\/Library\/Managed Preferences\/[^/]+\/com\.anthropic\.claudecode\.plist$/u,
    ),
    '/Library/Managed Preferences/com.anthropic.claudecode.plist',
  ]);
});
