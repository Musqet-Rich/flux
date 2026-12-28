import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { atTerminal } from '../test/at-terminal.ts';
import { tempFolder } from '../test/temp-folder.ts';
import type { RunningBox } from './start-box.ts';
import { startBox } from './start-box.ts';

let home = '';
const fault = vi.fn<(error: unknown) => void>();
const start = (relay = 'http://127.0.0.1:9'): Promise<RunningBox> =>
  startBox({ env: { FLUXD_RELAY: relay }, home, warn: () => {}, fault });

beforeEach(async () => {
  home = await tempFolder();
});
afterEach(() => {
  vi.useRealTimers();
});

test('closing it ends an open pairing at once, and lets another have the folder', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const box = await start();
  const pair = atTerminal(box.folder, 'pair');
  await pair.until('Ctrl-C ends it.');
  expect(vi.getTimerCount()).toBe(1);
  box.close();
  expect(vi.getTimerCount()).toBe(0);
  expect(await pair.code).toBe(1);
  const next = await start();
  expect(await atTerminal(next.folder, 'members').code).toBe(0);
  next.close();
  expect(fault).not.toHaveBeenCalled();
});

test('a wrong FLUXD_RELAY stops the start and leaves the folder free', async () => {
  await expect(start('relay.example.com')).rejects.toThrow('no address of a relay');
  (await start()).close();
});

test('shows one member by its id', async () => {
  const box = await start();
  const all = atTerminal(box.folder, 'members');
  await all.code;
  const id = all.screen().trimEnd().slice(-22);
  const one = atTerminal(box.folder, 'members', id);
  expect(await one.code).toBe(0);
  expect(all.screen()).not.toContain('Added through:');
  expect(one.screen()).toContain('Added through:');
  box.close();
});
