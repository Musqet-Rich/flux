import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { aside } from '../src/aside/aside.ts';
import { holdFolder } from '../src/hold-folder.ts';
import { cutAtKey } from './cut-at-key.ts';
import { version } from './install-world.ts';
import { listHead } from './list-head.ts';
import { type RemoveWorld, removeWorld } from './remove-world.ts';

const [here, other] = ['a'.repeat(22), 'b'.repeat(22)];

// Puts a box into this folder, of which every file says which one it is.
const boxIn = (folder: string, id: string): void => {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const files = {
    key: `{"id":"${id}"}`,
    'members.db': `${listHead}of ${id}`,
    'data-format': '1\n',
  };
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(folder, name), text, { mode: 0o600 });
  }
};

// The folders that have this file of a box in them, by which box it is of.
const foldersOf = ({ data }: RemoveWorld, name: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dirname(data))
      .filter((one) => one.startsWith('.fluxd') && existsSync(join(dirname(data), one, name)))
      .map((one) => {
        const path = join(dirname(data), one);
        return [/a{22}|b{22}/u.exec(readFileSync(join(path, name), 'utf8'))?.[0] ?? '', path];
      }),
  );

export interface CutOffMove {
  // What is there before the move, and whether a box is set aside or put back.
  readonly isBack: boolean;
  readonly hasBox: boolean;
  readonly isMoved: boolean;
  readonly which?: number;
}

// An installed fluxd where a move was cut off at the key. The one that is published is this `fluxd`.
const cutOff = async (
  installer: string,
  fluxd: string,
  { isBack, hasBox, isMoved, which }: CutOffMove,
): Promise<RemoveWorld> => {
  const world = await removeWorld(installer);
  world.publish(version, fluxd);
  const { data } = world;
  rmSync(data, { recursive: true });
  mkdirSync(join(data, 'worktrees', 'one'), { recursive: true });
  if (hasBox) boxIn(data, here);
  if (isBack) boxIn(`${data}.aside-1`, other);
  cutAtKey(() => (isBack ? aside.putBack(data) : aside.set(data)), isMoved, which);
  return world;
};

// As the program does that is moving it at this moment. Gives what lets go of it.
const hold = ({ data }: RemoveWorld): (() => void) => holdFolder(data);

export const movingWorld = { here, other, cutOff, hold, foldersOf };
