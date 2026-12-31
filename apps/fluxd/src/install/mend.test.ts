// @full-writes
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';
import { mendWorld, type MendWorld, next } from '../../test/mend-world.ts';
import { isWhole } from './is-whole.ts';

// `--keep-box` where an installer has put a fluxd already, for when that one cannot update itself.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex');

const inVersion = ({ places }: MendWorld, name: string): string =>
  join(places.versions, version, name);

test('a later version comes into force, and the one before stays to go back to', async () => {
  const world = await mendWorld(installer);
  const ran = await world.keep({ version: next });
  expect(ran).toMatchObject({ code: 0, error: '' });
  expect(ran.out).toContain(`fluxd ${next} is installed.`);
  expect(ran.out).toContain('Your devices are let in as before.');
  expect(readFileSync(world.places.inForce, 'utf8')).toBe(
    `current ${next} 24.11.0\nbefore ${version} 24.11.0\nhighest ${next}\n`,
  );
  expect(await world.starts()).toContain(`fluxd ${next},`);
  expect(isWhole(join(world.places.versions, version), version, world.github.keys)).toBe(true);
  expect(world.boxIs()).toEqual(world.box);
});

test.each<[string, (world: MendWorld) => void]>([
  ['nothing that is wrong', () => {}],
  [
    'no starter',
    ({ places }) => {
      rmSync(places.starter);
    },
  ],
  [
    'another starter',
    ({ places }) => {
      writeFileSync(places.starter, '#!/bin/sh\nexit 1\n');
    },
  ],
  [
    'a starter that cannot be run',
    ({ places }) => {
      chmodSync(places.starter, 0o600);
    },
  ],
  [
    'a starter that is closed',
    ({ places }) => {
      chmodSync(places.starter, 0);
    },
  ],
  [
    'a list from before it had a hash of the starter',
    ({ places }) => {
      const list = readFileSync(places.list, 'utf8');
      writeFileSync(places.list, list.replace(/^starter .*\n/mu, ''));
    },
  ],
  [
    'a list with a line that nobody knows yet',
    ({ places }) => {
      appendFileSync(places.list, 'later than this one\n');
    },
  ],
  [
    'no link',
    ({ places }) => {
      rmSync(places.link);
    },
  ],
  [
    'no in-force',
    ({ places }) => {
      rmSync(places.inForce);
    },
  ],
  [
    'an in-force that nobody can read',
    ({ places }) => {
      writeFileSync(places.inForce, '\0\0');
    },
  ],
  [
    'a changed program',
    (world) => {
      writeFileSync(inVersion(world, 'fluxd.mjs'), 'process.exit(1)');
    },
  ],
  [
    'no signature',
    (world) => {
      rmSync(inVersion(world, 'manifest.json.sig'));
    },
  ],
  [
    'a version that others can write in',
    ({ places }) => {
      chmodSync(join(places.versions, version), 0o770);
    },
  ],
  [
    'no version',
    ({ places }) => {
      rmSync(join(places.versions, version), { recursive: true });
    },
  ],
  [
    'no versions',
    ({ places }) => {
      rmSync(places.versions, { recursive: true });
    },
  ],
])('with %s all is there afterwards, and the box is as it was', async (_, damage) => {
  const world = await mendWorld(installer);
  damage(world);
  expect(await world.keep()).toMatchObject({ code: 0, error: '' });
  looksInstalled(world);
  expect(await world.starts()).toContain(`fluxd ${version},`);
  expect(world.boxIs()).toEqual(world.box);
});

test('the list keeps its older lines, and has the hash of each starter that was put there', async () => {
  const world = await mendWorld(installer);
  const { list, starter } = world.places;
  const unknown = 'later than this one';
  appendFileSync(list, `${unknown}\n`);
  const before = readFileSync(list, 'utf8').trim().split('\n');
  expect(before).toContain(`starter ${hashOf(world.starter)}`);
  const changed = `${world.starter}# another\n`;
  world.publish(version, undefined, changed);
  expect(await world.keep()).toMatchObject({ code: 0, error: '' });
  expect(readFileSync(starter, 'utf8')).toBe(changed);
  const after = readFileSync(list, 'utf8').trim().split('\n');
  expect(after.toSorted()).toEqual([...before, `starter ${hashOf(changed)}`].toSorted());
});

test('on a Mac the service is started anew, by the starter that was put back', async () => {
  const world = await mendWorld(installer);
  rmSync(world.places.starter);
  const ran = await world.keep({ platform: 'darwin' });
  expect(ran).toMatchObject({ code: 0, error: '' });
  expect(world.asked().at(-1)).toBe('service install stdin:0');
});

test.each([8, 12, 16])(
  'with a full disk (from step %i on) the old one goes on',
  async (fullFrom) => {
    const world = await mendWorld(installer);
    const { code, error } = await world.direct({ fullFrom, version: next, args: ['--keep-box'] });
    expect(code).toBe(1);
    expect(error).toContain('(ENOSPC), so what was in force stays so.');
    expect(await world.starts()).toContain(`fluxd ${version},`);
    expect(await world.keep({ version: next })).toMatchObject({ code: 0, error: '' });
    expect(await world.starts()).toContain(`fluxd ${next},`);
  },
);

// The update is named ahead of the line that puts this version in the place of what is there.
const inTurn = (one: string): RegExp =>
  new RegExp(`fluxd update\\n.*puts fluxd ${one} in its place.*\\n.*--keep-box\\n`, 'u');

test('without the word it only says what to type, the update first', async () => {
  const world = await mendWorld(installer);
  const before = readFileSync(world.places.inForce, 'utf8');
  const { source } = world.github;
  const line = (one: string): string =>
    `${source.files}/v${one}/install.sh | sh -s -- --keep-box\n`;

  const later = await world.type({ version: next });
  expect(later.code).toBe(1);
  expect(later.out).toMatch(inTurn(next));
  expect(later.out).toContain(line(next));

  appendFileSync(inVersion(world, 'licences.txt'), 'x');
  const damaged = await world.type();
  expect(damaged.code).toBe(1);
  expect(damaged.out).toMatch(inTurn(version));
  expect(damaged.out).toContain(line(version));
  expect(readFileSync(world.places.inForce, 'utf8')).toBe(before);

  // The line is no way for an older one, nor for what no installer made.
  await world.keep({ version: next });
  const older = await world.type();
  expect(older.out).toMatch(/To change it: fluxd update\n/u);
  expect(older.out).not.toContain('--keep-box');
  renameSync(world.places.list, `${world.places.list}.away`);
  expect((await world.type({ version: next })).out).not.toContain('--keep-box');
});
