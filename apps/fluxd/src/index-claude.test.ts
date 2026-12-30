import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { fluxdProgram, fluxdWith } from '../test/fluxd-program.ts';
import { goodClaude, hangingClaude } from '../test/stand-in.ts';
import { tempFolder } from '../test/temp-folder.ts';

let home = '';
let folder = '';
beforeEach(async () => {
  home = await tempFolder();
  folder = join(home, 'data');
});

test('the Claude Code of whoever runs the tests is never started', async () => {
  const mark = join(home, 'started');
  // As if it were installed here.
  const { bin } = await goodClaude(`echo x >> '${mark}'`);
  vi.stubEnv('PATH', [bin, process.env['PATH']].join(delimiter));
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const { child, until, ended, allErrors } = fluxdProgram(home, folder);
  await until('data folder');
  // By then it has tried the one that it found.
  await vi.waitFor(
    () => {
      expect(allErrors()).toContain('no-agents');
    },
    { timeout: 10_000 },
  );
  child.kill('SIGTERM');
  await ended;
  expect(existsSync(mark)).toBe(false);
});

// Whoever starts it, such as launchd, kills it after 20 seconds.
test('a Claude that hangs does not hold up the end', async () => {
  const { bin, hangs, alive } = await hangingClaude('start');
  const { child, until, ended, allErrors } = fluxdWith(home, folder, bin);
  await until('data folder');
  await hangs();
  const before = performance.now();
  child.kill('SIGTERM');
  expect((await ended).code).toBe(0);
  expect(performance.now() - before).toBeLessThan(12_000);
  expect(alive()).toEqual([]);
  expect(allErrors()).not.toContain('Flux needs');
}, 40_000);
