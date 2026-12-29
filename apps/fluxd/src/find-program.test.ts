import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { delimiter, join, relative } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../test/temp-folder.ts';
import { findProgram } from './find-program.ts';

test('the first one on the PATH that can be run, by the name it has there', async () => {
  const home = await tempFolder();
  const folders = ['none', 'text', 'folder', 'link', 'later'].map((name) => join(home, name));
  const [, text = '', folder = '', link = '', later = ''] = folders;
  await Promise.all([text, folder, link, later].map((one) => mkdir(one)));
  await mkdir(join(folder, 'tool'));
  await writeFile(join(text, 'tool'), '', { mode: 0o644 });
  await writeFile(join(later, 'tool'), '', { mode: 0o755 });
  await symlink(join(later, 'tool'), join(link, 'tool'));
  expect(findProgram('tool', folders.join(delimiter))).toBe(join(link, 'tool'));
  expect(findProgram('other', folders.join(delimiter))).toBeUndefined();
});

test('never one in a place that depends on the folder one is in', async () => {
  const folder = await tempFolder();
  await writeFile(join(folder, 'tool'), '', { mode: 0o755 });
  const path = ['', '.', relative(process.cwd(), folder)].join(delimiter);
  expect(findProgram('tool', path)).toBeUndefined();
  expect(findProgram('tool')).toBeUndefined();
});
