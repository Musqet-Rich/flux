import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { openBox } from '../src/open-box.ts';
import { openDataFolder } from '../src/open-data-folder.ts';

// Run as a program of its own by `open-box-trouble.test.ts`. It starts a box, adds one member and removes
// another, and says each step once it is done. At the step on the disk with the number it is given
// it is killed (`kill`), or the disk is full from there on (`full`).

const [, , folder = '', at = '', trouble = '', keep = '', drop = ''] = process.argv;

let step = 0;
const before = (): void => {
  step += 1;
  if (step < Number(at)) return;
  if (trouble === 'kill') process.kill(process.pid, 'SIGKILL');
  else throw Object.assign(new TypeError('no room'), { code: 'ENOSPC', errcode: 13 });
};

const names = ['openSync', 'writeFileSync', 'fsyncSync', 'closeSync', 'renameSync'] as const;
for (const name of names) {
  const original = fs[name] as (...given: unknown[]) => unknown;
  Object.assign(fs, {
    [name]: (...given: unknown[]) => {
      // A file that is open can be closed on a full disk too.
      if (trouble === 'kill' || name !== 'closeSync') before();
      return original(...given);
    },
  });
}
syncBuiltinESMExports();

// A proxy, so that the real one gets its database as `this`.
const exec: (text: string) => void = Reflect.get(DatabaseSync.prototype, 'exec');
Object.assign(DatabaseSync.prototype, {
  exec: new Proxy(exec, {
    apply: (real, database, given: [string]) => {
      if (!given[0].startsWith('ROLLBACK')) before();
      Reflect.apply(real, database, given);
    },
  }),
});

// Emptying the side file of the log writes too, and has an answer, so it is no `exec`.
const prepare: (text: string) => unknown = Reflect.get(DatabaseSync.prototype, 'prepare');
Object.assign(DatabaseSync.prototype, {
  prepare: new Proxy(prepare, {
    apply: (real, database, given: [string]) => {
      if (given[0].includes('wal_checkpoint')) before();
      return Reflect.apply(real, database, given);
    },
  }),
});

const say = (word: string): void => {
  fs.writeSync(1, `${word}\n`);
};

try {
  const box = await openBox(openDataFolder({ FLUXD_DATA: folder }, join(folder, 'home')));
  say(box.id);
  await box.members.add({ key: keep, type: 'app' });
  say('added');
  await box.members.add({ key: drop, type: 'app' });
  box.members.remove(box.members.all().find(({ key }) => key === drop)?.id ?? '');
  say('removed');
  box.close();
} catch (error) {
  say(`error ${error instanceof Error ? `${error.name}: ${error.message}` : ''}`);
}
