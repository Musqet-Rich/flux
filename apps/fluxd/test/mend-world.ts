import { execFile } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { installWorld, type InstallWorld } from './install-world.ts';
import { listHead } from './list-head.ts';
import type { Ended, Typed } from './start-installer.ts';

export const next = '3.0.0-rc.2';
export const third = '3.0.0-rc.3';

export const box = {
  key: `{"id":"${'a'.repeat(22)}"}`,
  'members.db': listHead,
  'data-format': '1\n',
};

export interface MendWorld extends InstallWorld {
  // Types the line with the word for it.
  readonly keep: (how?: Typed) => Promise<Ended>;
  // What the installed fluxd says when it starts.
  readonly starts: () => Promise<string>;
  // What `fluxd update --back` says, which the starter does by itself.
  readonly back: () => Promise<string>;
  // What is in the data folder is as it was.
  readonly boxIs: () => Record<string, string>;
  readonly box: Record<string, string>;
  // Each file in the folder of the program, with what is in it.
  readonly texts: () => Record<string, string>;
}

// A home folder with a box and an installed fluxd that goes on with it. Two later versions are published.
export const mendWorld = async (installer: string): Promise<MendWorld> => {
  const world = await installWorld(installer);
  mkdirSync(world.data, { mode: 0o700 });
  for (const [name, text] of Object.entries(box)) writeFileSync(join(world.data, name), text);
  world.publish(next);
  world.publish(third);
  const run = (...args: readonly string[]): Promise<string> =>
    new Promise((resolve) => {
      const env = { HOME: world.home, PATH: world.path };
      execFile(world.places.starter, args, { env }, (_, out, error) => {
        resolve(`${out}${error}`);
      });
    });
  const keep: MendWorld['keep'] = (how) => world.type({ ...how, args: ['--keep-box'] });
  await keep();
  return {
    ...world,
    keep,
    box,
    texts: () =>
      Object.fromEntries(
        world
          .made()
          .map((name) => join(world.home, name))
          .filter((path) => path.startsWith(world.places.program) && lstatSync(path).isFile())
          .map((path) => [path, readFileSync(path, 'utf8')]),
      ),
    boxIs: () =>
      Object.fromEntries(
        Object.keys(box).map((name) => [name, readFileSync(join(world.data, name), 'utf8')]),
      ),
    starts: () => run('--version'),
    back: () => run('update', '--back'),
  };
};
