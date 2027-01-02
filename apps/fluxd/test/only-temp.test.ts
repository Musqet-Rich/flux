import { userInfo } from 'node:os';
import { expect, test, vi } from 'vitest';

import { placesIn } from '../src/install/places-in.ts';
import { boxThere } from '../src/remove/box-there.ts';
import { eraseBox } from '../src/remove/erase-box.ts';
import { lookBeforeRemove } from '../src/remove/look-before-remove.ts';
import { takeWorktrees } from '../src/remove/take-worktrees.ts';
import { onlyTemp } from './only-temp.ts';
import { toRemoveThere } from './to-remove-there.ts';

// That no fluxd of a test removes anything outside the system's temp folder, whatever the test gives it. What is
// given here is not there, so nothing could be lost without the guard either.

const { check, sorry } = onlyTemp;
const nowhere = '/flux-no-such-folder';

test('each place that looks or deletes stops before it does anything', async () => {
  const program = vi.fn<() => undefined>();
  const home = '/Users/flux-no-such-user';
  const at = {
    ...toRemoveThere({ home, places: placesIn(home), launchctl: nowhere }, () => {}),
    program,
  };
  await expect(lookBeforeRemove(at)).rejects.toThrow(`${home} ${sorry}`);
  expect(program).not.toHaveBeenCalled();
  expect(() => boxThere(nowhere)).toThrow(sorry);
  expect(() => {
    eraseBox(nowhere, true);
  }).toThrow(sorry);
  const agreed = { going: [], begun: [], half: [] };
  await expect(takeWorktrees(nowhere, {}, agreed, () => {})).rejects.toThrow(sorry);
});

// The check only compares, so no function that deletes is ever given this path.
test('the home folder of whoever runs the tests is not in it', () => {
  const { homedir } = userInfo();
  expect(() => {
    check(homedir);
  }).toThrow(`${homedir} ${sorry}`);
});
