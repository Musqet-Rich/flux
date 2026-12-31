import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import { brokenPs } from '../../test/broken-ps.ts';
import type { UpdatableFluxd } from '../../test/updatable-fluxd.ts';
import { updatableFluxd } from '../../test/updatable-fluxd.ts';
import { placeRelease } from './place-release.ts';
import { programLock } from './program-lock.ts';

// What `ps` would say and does not is taken for the worse of the two.

const [rc1, rc2, rc3] = ['3.0.0-rc.1', '3.0.0-rc.2', '3.0.0-rc.3'] as const;

let fluxd: UpdatableFluxd;
beforeEach(async () => {
  fluxd = await updatableFluxd();
  fluxd.publish(rc3);
});

test('if nobody knows which versions are in use, none is cleared', async () => {
  fluxd.installed.inForce(`current ${rc2} 24.11.0`);
  const order = await fluxd.order();
  const end = brokenPs((args) => args.includes('args='));
  onTestFinished(end);
  expect(await placeRelease(order)).toMatchObject({ ok: true });
  expect(fluxd.names()).toEqual([rc1, rc2, rc3]);
  end();
  expect(await placeRelease(order)).toMatchObject({ ok: true });
  expect(fluxd.names()).toEqual([rc2, rc3]);
});

// A lock of a process that runs, which did not start then as far as `ps` knows.
const other = `.lock-${String(process.ppid)}-Thu_Jan_1_00_00_00_1970`;
const isLocked = (): boolean => readdirSync(fluxd.installed.program).includes(other);

test('whoever has the lock keeps it if nobody knows when they started', () => {
  const { program } = fluxd.installed;
  writeFileSync(join(program, other), '');
  const end = brokenPs((args) => args.includes(String(process.ppid)));
  onTestFinished(end);
  expect(programLock(program)).toBeUndefined();
  expect(isLocked()).toBe(true);
  end();
  expect(programLock(program)).toBeDefined();
  expect(isLocked()).toBe(false);
});

test('the starter leaves it to them too', async () => {
  const { program, starter, read, script, run } = fluxd.installed;
  writeFileSync(join(program, other), '');
  const [ahead, after, ...more] = read(starter).split('\nstart_of() {\n');
  expect(more).toEqual([]);
  // It only knows of itself.
  script(starter, `${String(ahead)}\nstart_of() {\n  [ "$1" = $$ ] || return 0\n${String(after)}`);
  const before = fluxd.inForce();
  expect(await run({}, 'update', '--back')).toMatchObject({ code: 1, out: '' });
  expect(fluxd.inForce()).toBe(before);
  expect(isLocked()).toBe(true);
});

test('without any `ps` it says so', async () => {
  const order = await fluxd.order();
  onTestFinished(brokenPs(() => true));
  expect(await placeRelease(order)).toEqual({
    ok: false,
    why: 'not_usable',
    says: 'The program "ps" does not work on this box, and an update needs it. Nothing was changed.',
  });
  expect(fluxd.names()).toEqual([rc1, rc2]);
});
