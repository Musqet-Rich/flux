import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../../test/temp-folder.ts';
import { claudeVersion } from './claude-version.ts';

const env = { PATH: process.env['PATH'] ?? '' };

test('a program that ignores being told to end is not waited for', async () => {
  const program = join(await tempFolder(), 'claude');
  const slow = 'for i in $(seq 80); do sleep 0.1; done; echo "2.1.358 (Claude Code)"';
  await writeFile(program, `#!/bin/sh\ntrap '' TERM\n${slow}\n`, { mode: 0o755 });
  const before = performance.now();
  await expect(claudeVersion(program, { env, withinMs: 2000 })).resolves.toEqual({
    not: 'running',
  });
  expect(performance.now() - before).toBeLessThan(6000);
}, 15_000);
