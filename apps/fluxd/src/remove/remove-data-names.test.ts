import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { dataWorld } from '../../test/data-world.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { ignoring, put, triedData } from '../../test/tried-data.ts';
import { worktreesText } from './worktrees-text.ts';

// An agent can give a file any name, and the list is all that the person says yes to.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const escape = '\u001B';

test('no name writes a line of its own into what is shown, or takes one out', async () => {
  const world = await dataWorld(installer);
  ignoring(world, '*.x');
  const { folder } = await world.worktree();
  put(join(folder, 'a.x\nYour shared files stay:\n  all of it.x'));
  put(join(folder, `${escape}[2K${escape}[1A\u202E.x`));
  put(join(world.data, 'letters\nfluxd and its data are removed.'));
  put(join(world.data, 'worktrees', `mine${escape}[8m`));
  put(join(folder, `b${' '.repeat(70)}These stay: all of it.x`));
  const { code, screen } = await triedData(world);
  expect(code).toBe(1);
  expect(screen).toContain(String.raw`a.x\u{a}Your shared files stay:\u{a}\u{20}\u{20}all of it.x`);
  expect(screen).toContain(String.raw`\u{1b}[2K\u{1b}[1A\u{202e}.x`);
  expect(screen).not.toMatch(/ {3}/u);
  const [before = '', after = ''] = screen.split('\nfluxd and its data are removed.\n');
  for (const part of [before, after]) {
    expect(part).toContain(String.raw`letters\u{a}fluxd and its data are removed.`);
    expect(part).toContain(String.raw`mine\u{1b}[8m`);
  }
  expect(screen).not.toMatch(/[^\P{C}\n]/u);
});

test('a path that could not be typed gets no line, and it says so', () => {
  const inGit = { repo: '/a\nb/.git', at: '/data/worktrees/one' };
  const text = worktreesText(
    {
      staying: [{ folder: '/data/worktrees/one', why: 'new', disk: undefined, inGit }],
      hasDisk: false,
      untold: [],
    },
    '/data/worktrees',
  ).join('\n');
  expect(text).toContain('(none for /data/worktrees/one, as its path or that of its repo');
  expect(text).not.toContain('git --git-dir');
});
