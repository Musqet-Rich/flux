import { expect, test } from 'vitest';

import { managedPlaces } from './managed-places.ts';

test('the places are those of the system', () => {
  expect(managedPlaces('linux')).toMatchObject({ folder: '/etc/claude-code', preferences: [] });
  const mac = managedPlaces('darwin');
  expect(mac.folder).toBe('/Library/Application Support/ClaudeCode');
  expect(mac.preferences).toEqual([
    expect.stringMatching(
      /^\/Library\/Managed Preferences\/[^/]+\/com\.anthropic\.claudecode\.plist$/u,
    ),
    '/Library/Managed Preferences/com.anthropic.claudecode.plist',
  ]);
});
