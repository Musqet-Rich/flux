import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { type BuiltWorld, builtWorld, laterVersion as later } from '../../test/built-world.ts';
import { bundledFluxd } from '../../test/bundled-fluxd.ts';
import type { Running } from '../../test/fluxd-program.ts';
import { person } from '../../test/people.ts';
import { versionBefore } from '../../test/version-before.ts';
import { aside } from '../aside/aside.ts';
import { openBox } from '../open-box.ts';

// An installed fluxd is updated, and the operator goes back, all with programs as they are built.

const bundle = await bundledFluxd();
const before = versionBefore(bundle);

let world: BuiltWorld;
beforeEach(async () => {
  world = await builtWorld(bundle, before);
});

const ended = async (running: Running): Promise<void> => {
  running.child.kill('SIGTERM');
  expect(await running.ended).toMatchObject({ code: 0 });
};
// Two apps that the box let in.
const phones = async (): Promise<{ lost: string; kept: string }> => {
  const [lost, kept] = [await person(), await person()];
  const box = await openBox(world.data);
  await box.members.add({ key: lost.key, type: 'app', name: 'Lost phone' });
  await box.members.add({ key: kept.key, type: 'app', name: 'Kept phone' });
  box.close();
  return { lost: lost.id, kept: kept.id };
};

test('the version before goes on with the data, and who was removed since stays removed', async () => {
  const { home, data, fluxd, putInForce, started, said, back } = world;
  const { lost, kept } = await phones();
  putInForce('before');
  await ended(await started(before.version));

  putInForce('later');
  const newer = await started(later);
  const removing = fluxd.typed(home, data, `fluxd members remove ${lost}`);
  await removing.until('Press Enter if it is not:');
  removing.child.stdin.write('\n');
  await removing.until('Press Enter if it is right:');
  removing.child.stdin.write('\n');
  await removing.until('(yes/no)');
  removing.child.stdin.write('yes\n');
  expect(await removing.ended).toMatchObject({ code: 0 });

  expect(await back()).toEqual({
    code: 0,
    error: '',
    out: `fluxd ${before.version} is in force again, in place of ${later}.\nIf a fluxd of this program runs, stop it and start it again.\n`,
  });
  await ended(newer);
  // So that the next start takes this for an update and not for a crash.
  expect(readFileSync(join(data, 'updating'), 'utf8')).toBe(`${before.version}\n`);

  const older = await started(before.version);
  expect(older.allErrors()).not.toContain('aside');
  const members = await said('members');
  expect(members).toContain(kept);
  expect(members).not.toContain(lost);
  expect(await said('members', lost)).toContain('Removed for good.');
  await ended(older);
}, 60_000);

test('over a raised format the box from before comes back, with who was removed since', async () => {
  const { data, putInForce, started, said, back } = world;
  const { lost } = await phones();
  // What a later one does and leaves, that has raised it.
  aside.set(data);
  writeFileSync(join(data, 'data-format'), '1000\n');
  writeFileSync(join(data, 'key'), 'of the later one');
  putInForce('later');

  const { code, out } = await back();
  expect(code).toBe(0);
  expect(out).toContain(`puts back the box that is set aside in ${data}.aside-1.`);
  expect(out).toContain('one that was removed since may be in again:\n');
  expect(out).toContain(`id ${lost}\n`);
  const older = await started(before.version);
  expect(older.allErrors()).toContain(`is back in ${data}.`);
  expect(await said('members')).toContain(lost);
  expect(readFileSync(`${data}.aside-2/key`, 'utf8')).toBe('of the later one');
  await ended(older);
}, 60_000);

test('the version before leaves later data alone if nobody went back to it', async () => {
  const { home, data, fluxd, putInForce } = world;
  await phones();
  aside.set(data);
  (await openBox(data)).close();
  writeFileSync(join(data, 'data-format'), '1000\n');
  const key = readFileSync(join(data, 'key'), 'utf8');
  // As if it was put there by hand.
  putInForce('before');
  const { code, error } = await fluxd.run(home, data).ended;
  expect(code).toBe(1);
  expect(error).toContain('written by a later candidate');
  expect(readFileSync(join(data, 'key'), 'utf8')).toBe(key);
  expect(existsSync(`${data}.aside-1/key`)).toBe(true);
}, 60_000);
