// @full-writes
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, readdirSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import type { UpdatableFluxd } from '../../test/updatable-fluxd.ts';
import { updatableFluxd } from '../../test/updatable-fluxd.ts';
import type { PlacedRelease, ToPlace } from './place-release.ts';
import { placeRelease } from './place-release.ts';
import { programLock } from './program-lock.ts';

const [rc1, rc2, rc3, rc4] = ['3.0.0-rc.1', '3.0.0-rc.2', '3.0.0-rc.3', '3.0.0-rc.4'] as const;

let fluxd: UpdatableFluxd;
beforeEach(async () => {
  fluxd = await updatableFluxd();
  fluxd.publish(rc3);
});

const placed = async (about?: Partial<ToPlace>): Promise<PlacedRelease> => {
  const placing = await placeRelease(await fluxd.order(about));
  expect.assert(placing.ok);
  return placing.placed;
};
const update = async (about?: Partial<ToPlace>): Promise<void> => {
  expect(await (await placed(about)).switchTo()).toEqual({ ok: true });
};
const put = (path: string, text: string): void => {
  fluxd.installed.script(join(fluxd.versions, path), text);
};
const filesAsked = (): string[] => fluxd.github.asked.filter((path) => path.endsWith('.mjs'));

const old = `current ${rc2} 24.11.0\nbefore ${rc1} 24.11.0\nhighest ${rc2}\n`;
const next = `current ${rc3} 24.11.0\nbefore ${rc2} 24.11.0\nhighest ${rc3}\n`;

test('puts it beside the others, and only the switch puts it in force', async () => {
  const { version, switchTo } = await placed();
  expect(version).toBe(rc3);
  expect(fluxd.names()).toEqual([rc1, rc2, rc3]);
  expect(fluxd.inForce()).toBe(old);
  expect((await fluxd.start()).out).toContain(`fluxd ${rc2},`);
  expect(await switchTo()).toEqual({ ok: true });
  expect(fluxd.inForce()).toBe(next);
  expect((await fluxd.start()).out).toContain(`fluxd ${rc3},`);
  expect(readdirSync(join(fluxd.versions, rc3)).toSorted()).toEqual([
    'fluxd.mjs',
    'install.sh',
    'licences.txt',
    'manifest.json',
    'manifest.json.sig',
    'starter.sh',
  ]);
});

test('an update that is dropped changes nothing, and the next one takes what is there', async () => {
  (await placed()).drop();
  expect(fluxd.inForce()).toBe(old);
  expect(filesAsked()).toHaveLength(1);
  await update();
  expect(filesAsked()).toHaveLength(1);
  expect(fluxd.inForce()).toBe(next);
});

test('the one before is the one that ran, also if another was put in force since', async () => {
  await update();
  fluxd.publish(rc4);
  await update();
  expect(fluxd.inForce()).toBe(`current ${rc4} 24.11.0\nbefore ${rc2} 24.11.0\nhighest ${rc4}\n`);
  expect((await fluxd.start()).out).toContain(`fluxd ${rc4},`);
});

test('the highest never falls, and lines it does not know stay', async () => {
  fluxd.installed.inForce(`current ${rc2} 24.11.0`, 'later what', `highest ${rc3}`, 'more');
  await update();
  expect(fluxd.inForce()).toBe(`${next}later what\nmore\n`);
  fluxd.installed.inForce(`current ${rc2} 24.11.0`, `highest ${rc4}`);
  const placing = await placeRelease(await fluxd.order());
  expect(placing).toMatchObject({ ok: false, why: 'changed' });
});

test('clears what a killed update left, and nothing else', async () => {
  for (const name of ['.new-abC123', '.new-mine-too', '.other']) put(`${name}/a`, '');
  put('.new-aaaaaa', 'a file');
  await placed();
  expect(fluxd.names()).toEqual(['.new-aaaaaa', '.new-mine-too', '.other', rc1, rc2, rc3]);
});

test('clears the versions that nobody can go back to at the next update', async () => {
  await update();
  expect(fluxd.names()).toEqual([rc1, rc2, rc3]);
  fluxd.publish(rc4);
  put('of-mine/a', '');
  await update({ running: rc3 });
  expect(fluxd.names()).toEqual([rc2, rc3, rc4, 'of-mine']);
});

test('does not take a version away from a process that has it', async () => {
  put('3.0.0-rc.99/a.mjs', '');
  put(`${rc1}/fluxd.mjs`, 'console.log("up"); process.stdin.resume();');
  const child = spawn(process.execPath, [join(fluxd.versions, rc1, 'fluxd.mjs')]);
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  await new Promise((resolve) => {
    child.stdout.once('data', resolve);
  });
  fluxd.installed.inForce(`current ${rc2} 24.11.0`);
  await placed();
  expect(fluxd.names()).toEqual([rc1, rc2, rc3]);
  const ended = new Promise((resolve) => {
    child.once('exit', resolve);
  });
  child.kill('SIGKILL');
  await ended;
  await placed();
  expect(fluxd.names()).toEqual([rc2, rc3]);
});

test.each([
  [
    'another program',
    (): void => {
      put(`${rc3}/fluxd.mjs`, 'console.log("other")');
    },
  ],
  [
    'only a part',
    (): void => {
      rmSync(join(fluxd.versions, rc3, 'licences.txt'));
    },
  ],
  [
    'a signature of nobody',
    (): void => {
      put(`${rc3}/manifest.json.sig`, 'x'.repeat(64));
    },
  ],
  [
    'one file more',
    (): void => {
      put(`${rc3}/more.mjs`, '');
    },
  ],
  [
    'a link for a file',
    (): void => {
      const file = join(fluxd.versions, rc3, 'licences.txt');
      renameSync(file, join(fluxd.versions, 'elsewhere'));
      symlinkSync('../elsewhere', file);
    },
  ],
])('a folder of that version with %s in it is made anew', async (_, spoil) => {
  const { switchTo } = await placed();
  spoil();
  expect(await switchTo()).toMatchObject({ ok: false, why: 'changed' });
  expect(fluxd.inForce()).toBe(old);
  await update();
  expect((await fluxd.start()).out).toContain(`fluxd ${rc3},`);
  expect(filesAsked()).toHaveLength(2);
});

test('a folder of that version that was signed with other files is made anew', async () => {
  await placed();
  const program = `console.log('fluxd ${rc3}, signed later');`;
  fluxd.publish(rc3, { program });
  await update();
  expect(fluxd.installed.read(join(fluxd.versions, rc3, 'fluxd.mjs'))).toBe(program);
});

test('the version that runs stays, also if somebody went back from it', async () => {
  expect((await fluxd.installed.run({}, 'update', '--back')).code).toBe(0);
  await placed();
  expect(fluxd.names()).toEqual([rc1, rc2, rc3]);
});

test('one with other files that is the way back is not touched, and says so', async () => {
  put(`${rc3}/fluxd.mjs`, 'console.log("other")');
  fluxd.installed.inForce(`current ${rc2} 24.11.0`, `before ${rc3} 24.11.0`);
  expect(await placeRelease(await fluxd.order())).toMatchObject({ ok: false, why: 'not_usable' });
  expect(readdirSync(join(fluxd.versions, rc3))).toEqual(['fluxd.mjs']);
});

test('a Node that is too old is found before anything is loaded', async () => {
  fluxd.publish(rc3, { node: '26.0.0' });
  expect(await placeRelease(await fluxd.order())).toEqual({
    ok: false,
    why: 'node_too_old',
    says: `fluxd ${rc3} needs Node 26.0.0 or later, and none was found. Update Node, then try again.`,
  });
  expect(filesAsked()).toEqual([]);
  expect(fluxd.names()).toEqual([rc1, rc2]);
});

test('a Node that is gone by the time of the switch keeps it from being done', async () => {
  const { switchTo } = await placed();
  rmSync(join(fluxd.installed.home, 'bin/node'));
  expect(await switchTo()).toMatchObject({ ok: false, why: 'node_too_old' });
  expect(fluxd.inForce()).toBe(old);
});

test('nothing is placed or switched while somebody else has the lock', async () => {
  const release = programLock(fluxd.installed.program);
  expect(await placeRelease(await fluxd.order())).toMatchObject({ ok: false, why: 'under_way' });
  expect(fluxd.names()).toEqual([rc1, rc2]);
  release?.();
  const { switchTo } = await placed();
  const again = programLock(fluxd.installed.program);
  expect(again).toBeDefined();
  expect(await switchTo()).toMatchObject({ ok: false, why: 'under_way' });
  expect(fluxd.inForce()).toBe(old);
  again?.();
  expect(await switchTo()).toEqual({ ok: true });
});

test('does not switch if somebody went back in the meantime', async () => {
  const { switchTo } = await placed();
  expect((await fluxd.installed.run({}, 'update', '--back')).code).toBe(0);
  const now = fluxd.inForce();
  expect(await switchTo()).toMatchObject({ ok: false, why: 'changed' });
  expect(fluxd.inForce()).toBe(now);
});

const folder = (): string => fluxd.installed.program;
test.each([
  [
    'others may write in it',
    (): void => {
      chmodSync(folder(), 0o775);
    },
  ],
  [
    'others may write in its versions',
    (): void => {
      chmodSync(fluxd.versions, 0o777);
    },
  ],
  [
    'its versions are a link',
    (): void => {
      renameSync(fluxd.versions, `${fluxd.versions}-2`);
      symlinkSync(`${fluxd.versions}-2`, fluxd.versions);
    },
  ],
  [
    'nothing says what is in force',
    (): void => {
      rmSync(join(folder(), 'in-force'));
    },
  ],
  [
    'what is in force cannot be read',
    (): void => {
      fluxd.installed.inForce('current what');
    },
  ],
])('does nothing with a program folder if %s', async (_, spoil) => {
  const order = await fluxd.order();
  spoil();
  expect(await placeRelease(order)).toMatchObject({ ok: false, why: 'not_usable' });
  expect(filesAsked()).toEqual([]);
});

test('what cannot be loaded leaves nothing behind', async () => {
  const order = await fluxd.order();
  fluxd.github.answer(`/files/v${rc3}/starter.sh`, (answer) => answer.end('x'));
  expect(await placeRelease(order)).toMatchObject({ ok: false, why: 'not_trusted' });
  fluxd.github.answer(`/files/v${rc3}/starter.sh`, (answer) => answer.writeHead(500).end());
  expect(await placeRelease(order)).toMatchObject({ ok: false, why: 'unreachable' });
  expect(await placeRelease({ ...order, signal: AbortSignal.abort() })).toMatchObject({
    ok: false,
    why: 'unreachable',
  });
  expect(fluxd.names()).toEqual([rc1, rc2]);
});

test('says nothing of a path of this box', async () => {
  mkdirSync(join(fluxd.versions, rc3, 'in the way'), { recursive: true });
  fluxd.installed.inForce(`current ${rc2} 24.11.0`, `before ${rc3} 24.11.0`);
  const placing = await placeRelease(await fluxd.order());
  expect.assert(!placing.ok);
  expect(placing.says).toMatch(/^[A-Z][^/]+\.$/u);
});
