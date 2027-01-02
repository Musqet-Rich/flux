// @full-writes
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';
import { mendWorld, type MendWorld, next, third } from '../../test/mend-world.ts';
import { serviceLeft } from '../../test/service-left.ts';

// A fluxd is there and its box is one that this version cannot go on with. What is named goes through.

let [installer, later, fluxd] = ['', '', ''];
beforeAll(async () => {
  [installer, later, fluxd] = await Promise.all([
    bundled('test/install-entry.ts', version),
    // The installer of a release whose data has a later form.
    bundled('test/install-entry.ts', version, true),
    bundled('src/index.ts', version),
  ]);
});

const keep = ['--keep-box'];
const here = { platform: 'darwin', uid: 501 } as const;
const toEnd = 'launchctl bootout gui/501/me.fluxagent.fluxd';

// The lines to type, without what only explains them.
const linesIn = (says: string): string[] =>
  [...says.matchAll(/^ {2}(\S.*)$/gmu)].map(([, line = '']) => line);

const lineOf = ({ github }: MendWorld, one: string, word: string): string =>
  `curl -fsSL --proto '=https' ${github.source.files}/v${one}/install.sh | sh -s -- ${word}`;

const toMove = ({ places: { program } }: MendWorld): string =>
  `mv '${program}' '${program}.damaged'`;

test('data of an earlier form: the version that was there goes back in', async () => {
  const world = await mendWorld(installer);
  await world.keep({ version: next });
  rmSync(world.places.starter);
  const says = await refused(world, { installer: later, version: third, args: keep });
  expect(says).toContain('an earlier fluxd wrote it, and this one cannot read it.');
  expect(linesIn(says)).toEqual([lineOf(world, next, '--keep-box')]);
  expect(says).toContain('Then type: fluxd update\n');
  expect(says).not.toContain('later release');
  expect(await world.keep({ version: next })).toMatchObject({ code: 0, error: '' });
  expect(await world.starts()).toContain(`fluxd ${next},`);
  expect(world.boxIs()).toEqual(world.box);
});

test.each<[string, (data: string) => void]>([
  [
    'of an earlier form, from this very version',
    (data) => {
      writeFileSync(join(data, 'data-format'), '0\n');
    },
  ],
  [
    'of a later form',
    (data) => {
      writeFileSync(join(data, 'data-format'), '2\n');
    },
  ],
  [
    'of no form that can be read',
    (data) => {
      writeFileSync(join(data, 'data-format'), 'x');
    },
  ],
  [
    'that has lost its member list, such as in a deletion that was cut off',
    (data) => {
      rmSync(join(data, 'members.db'));
      writeFileSync(join(data, 'log.db'), 'x');
    },
  ],
  [
    'whose member list is empty, as a fluxd leaves it that was started on half a box',
    (data) => {
      writeFileSync(join(data, 'members.db'), '');
    },
  ],
])('data %s: the lines set it aside, one after the other', async (_, change) => {
  const world = await mendWorld(installer);
  world.publish(version, fluxd);
  change(world.data);
  const says = await refused(world, { args: keep });
  const [move = '', ...more] = linesIn(says);
  expect(move).toBe(toMove(world));
  expect(more).toEqual([lineOf(world, version, '--set-aside')]);
  execFileSync('/bin/sh', ['-c', move]);
  expect(await world.type({ args: ['--set-aside'] })).toMatchObject({ code: 0, error: '' });
  looksInstalled(world);
  expect(existsSync(join(`${world.data}.aside-1`, 'key'))).toBe(true);
  expect(existsSync(join(world.data, 'key'))).toBe(false);
});

test('data of a later form: the version that was there is not named, as it cannot read it', async () => {
  const world = await mendWorld(installer);
  writeFileSync(join(world.data, 'data-format'), '2\n');
  const says = await refused(world, { version: next, args: keep });
  expect(linesIn(says)).toEqual([toMove(world), lineOf(world, next, '--set-aside')]);
  expect(says).toContain('\nOr take the line of a later release.\n');
});

test('on a Mac its own service is ended first', async () => {
  const world = await mendWorld(installer);
  const service = serviceLeft(world);
  writeFileSync(join(world.data, 'data-format'), 'x');
  const says = await refused(world, { ...here, args: keep });
  const [end, move = '', ...more] = linesIn(says);
  expect(end).toBe(toEnd);
  expect(move).toBe(toMove(world));
  expect(more).toEqual([lineOf(world, version, '--set-aside')]);
  expect(says).toContain('Wait until then.\n');
  service.end();
  execFileSync('/bin/sh', ['-c', move]);
  const ran = await world.type({ ...here, args: ['--set-aside'] });
  expect(ran).toMatchObject({ code: 0, error: '' });
  expect(world.asked()).toEqual(['data aside stdin:0', 'service install stdin:0']);
});
