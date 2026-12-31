import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, vi } from 'vitest';

import { atTerminal } from '../test/at-terminal.ts';
import { type FluxdAt, fluxdAt } from '../test/fluxd-program.ts';
import { nextVersion } from '../test/hand-update.ts';
import { filesIn, tempFolder } from '../test/temp-folder.ts';

// From its sources, which takes it a while to load on a busy machine.
vi.setConfig({ testTimeout: 20_000 });

const programOf = (name: string): FluxdAt =>
  fluxdAt(fileURLToPath(new URL(`../test/${name}.ts`, import.meta.url)));
const updating = programOf('updating-program');
const hanging = programOf('hanging-program');

test('after an update it ends by itself, so that its service starts the new version', async () => {
  const home = await tempFolder();
  const folder = join(home, 'data');
  const running = updating.run(home, folder);
  await running.until('data folder');
  const at = atTerminal(folder, 'update');
  expect(await at.code).toBe(0);
  expect(at.complaints).toEqual([]);
  expect(at.screen()).toContain(`${nextVersion} is in force.`);
  const { code, error, out } = await running.ended;
  expect({ code, error }).toEqual({ code: 0, error: '' });
  expect(out).toContain('fluxd ends, so that its service starts the new version.');
  expect(await filesIn(folder)).not.toContain('terminal.sock');
  expect(await filesIn(folder)).toContain('updating');
});

test('one that hangs at that end is over after a minute, as nobody else would end it', async () => {
  const home = await tempFolder();
  const folder = join(home, 'data');
  const running = hanging.run(home, folder);
  await running.until('data folder');
  const at = atTerminal(folder, 'update');
  await running.until('fluxd ends, so that');
  expect(await running.ended).toMatchObject({ code: 0, signal: null, error: '' });
  expect(await at.code).toBe(1);
});
