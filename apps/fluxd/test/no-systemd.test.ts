import { expect, test } from 'vitest';

import { systemdPrograms } from '../src/service/systemd-programs.ts';
import { noLaunchctl } from './no-launchctl.ts';

// On a computer with Linux there is a real one.
test('no fluxd of a test finds systemd', () => {
  expect(noLaunchctl.isIn(`/fluxd/src/${noLaunchctl.systemdPlace}`)).toBe(true);
  expect(systemdPrograms()).toBeUndefined();
});
