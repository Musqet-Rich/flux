// @full-writes
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';

import { isAlive } from '../../test/open-app.ts';
import { tempFolder } from '../../test/temp-folder.ts';

const program = join(import.meta.dirname, '../../test/run-log-in.ts');

test('a sign-in that waits ends with fluxd, however that ends', async () => {
  const file = join(await tempFolder(), 'pid');
  const child = spawn(process.execPath, [program, file], { stdio: ['ignore', 'pipe', 'inherit'] });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  await once(child.stdout, 'data');
  const text = readFileSync(file, 'utf8');
  expect(text).toMatch(/^[1-9]\d*\n$/u);
  const pid = Number(text);
  expect(isAlive(pid)).toBe(true);
  child.kill('SIGKILL');
  await vi.waitFor(() => {
    expect(isAlive(pid)).toBe(false);
  });
});
