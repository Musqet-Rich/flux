import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, test, vi } from 'vitest';

import { dataWorld, type DataWorld } from '../../test/data-world.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { serviceLeft } from '../../test/service-left.ts';

// `fluxd remove --with-data`. launchctl is a stand-in in all of these, and each home a temp folder.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const put = (path: string, text = 'x'): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const [here, other] = ['a'.repeat(22), 'b'.repeat(22)];

// With a box that was set aside, a worktree with nothing new in it, one with work, and shared files.
const fullWorld = async (): Promise<DataWorld & { clean: string; work: string }> => {
  const world = await dataWorld(installer);
  serviceLeft(world);
  put(join(`${world.data}.aside-1`, 'key'), `{"id":"${other}"}`);
  put(join(`${world.data}.aside-1`, 'attachments', 'one'));
  put(join(world.main, '.git/info/exclude'), '.env\nout/\n');
  const [{ folder: clean }, { folder: work }] = [
    await world.worktree('a'),
    await world.worktree('b'),
  ];
  put(join(clean, '.env'));
  put(join(clean, 'out', 'built'));
  put(join(work, 'new.txt'), 'nowhere else');
  put(join(world.data, 'files', 'picture.png'));
  return { ...world, clean, work };
};

test('without worktrees and files nothing is left, and the whole list is shown before', async () => {
  const world = await dataWorld(installer);
  const { data } = world;
  serviceLeft(world);
  put(join(data, 'attachments', 'deep', 'one'));
  // What is empty goes too, also with what a system puts into a folder.
  put(join(data, 'files', '.DS_Store'));
  mkdirSync(join(data, 'worktrees'));
  const { code, screen, asked } = await world.removeData();
  expect(screen).toBe(`This is deleted for good:
  the box in ${data}: its key and its pairing with your devices and other boxes, and all sessions with their whole history, attachments and notes
  fluxd itself, and its service if it has one
Your repos and all branches stay too, and what Claude Code itself keeps of its chats.
fluxd and its data are removed.
${data} is gone.
Your other boxes still list it. To take it off there, type this at one of them, or remove it in the app under Settings, Devices:
  fluxd members remove ${here}
`);
  expect(asked).toEqual([
    `Delete all of this, in ${data} and beside it? It cannot be undone.\nType yes to delete it. Anything else changes nothing:`,
  ]);
  expect(code).toBe(0);
  expect(world.made()).toEqual(['Library', 'Library/LaunchAgents']);
  expect(readFileSync(join(world.launchctl, '../asked'), 'utf8')).toContain('bootout gui/501/');
});

test('all that goes is named before the question, and only that goes', async () => {
  const world = await fullWorld();
  const { data, clean, work, main } = world;
  let before = '';
  const { code, screen } = await world.removeData(() => {
    before = readFileSync(join(clean, '.env'), 'utf8');
    return true;
  });
  expect(before).toBe('x');
  const [list = '', end = ''] = screen.split(
    'Your repos and all branches stay too, and what Claude Code itself keeps of its chats.\n',
  );
  const why = `\n  ${work}: It has changes or new files without a commit.\n`;
  expect(list).toContain(`\n  the box that was set aside in ${data}.aside-1, with all of that\n`);
  expect(list).toContain(`\n  the worktree ${clean}, with what git ignores in it: .env, out/\n`);
  expect(list).toContain(`\nThese worktrees stay, as work in them may be nowhere else:${why}`);
  expect(list).toContain(`\nYour shared files stay:\n  ${join(data, 'files')}\n`);

  // That stays is meant so.
  expect(code).toBe(0);
  expect(end).toContain(`What stays is in ${data}.\n`);
  expect(end).toContain(why);
  expect(end).toContain(`  fluxd members remove ${here}\n  fluxd members remove ${other}\n`);
  expect(readFileSync(join(work, 'new.txt'), 'utf8')).toBe('nowhere else');
  expect(existsSync(join(data, 'files', 'picture.png'))).toBe(true);
  expect([clean, `${data}.aside-1`, join(data, 'key')].filter((one) => existsSync(one))).toEqual(
    [],
  );
  expect(world.known()).toEqual([main, work]);
});

test('the lines that take a worktree away later work, once its work is saved', async () => {
  const world = await fullWorld();
  const { screen } = await world.removeData();
  const lines = screen.split('\n').filter((line) => line.startsWith('  git --git-dir='));
  expect(lines).toHaveLength(2);
  rmSync(join(world.work, 'new.txt'));
  world.given.program('typed', `#!/bin/sh\n${lines.join('\n')}\n`);
  world.given.git(world.main, '-c', 'alias.typed=!typed', 'typed');
  expect(world.known()).toEqual([world.main]);
  expect(existsSync(world.work)).toBe(false);
});

test('anything but a yes changes nothing, and it says so', async () => {
  const world = await fullWorld();
  const before = world.made();
  const { code, screen } = await world.removeData(() => false);
  expect(code).toBe(1);
  expect(screen).toMatch(/\nNothing was changed\.\n$/u);
  expect(world.made()).toEqual(before);
  expect(readFileSync(join(world.launchctl, '../asked'), 'utf8')).not.toContain('bootout');
});

test('without a terminal it shows the list, changes nothing and says so', async () => {
  const world = await fullWorld();
  const before = world.made();
  let screen = '';
  const print = (text: string): void => {
    screen += text;
  };
  // A yes to the other question is none to this one.
  const how = { askForGood: undefined, ask: () => Promise.resolve(true), print };
  await expect(world.removeData(undefined, how)).rejects.toThrow(
    'Only a person at a terminal can say yes, without a pipe or a file. Nothing was changed.',
  );
  expect(screen).toContain(`the worktree ${world.clean}, with what git ignores`);
  expect(world.made()).toEqual(before);
});

test('sessions at work are named above the one question', async () => {
  const world = await dataWorld(installer);
  serviceLeft(world);
  const atWork = vi.fn<() => Promise<string[]>>().mockResolvedValue(['"Mend the door"']);
  const { screen, asked } = await world.removeData(() => false, { atWork });
  expect(screen).toContain('and their turns end with it:\n  "Mend the door"\n');
  expect(asked).toHaveLength(1);
});
