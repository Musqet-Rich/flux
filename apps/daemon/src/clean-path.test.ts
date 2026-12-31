import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { cleanPath } from './clean-path.ts';

const cleaned = (path: string): string | undefined => {
  const env: NodeJS.ProcessEnv = { PATH: path };
  cleanPath(env);
  return env['PATH'];
};

test('only absolute parts are kept, in their order', () => {
  expect(cleaned('/a/bin:.:/b/bin')).toBe('/a/bin:/b/bin');
  expect(cleaned(':/a/bin::/b/bin:')).toBe('/a/bin:/b/bin');
  expect(cleaned('./bin:node_modules/.bin:..:~/bin:/a/bin')).toBe('/a/bin');
  expect(cleaned('/a/bin:/b/bin')).toBe('/a/bin:/b/bin');
});

test("a PATH with nothing left is the system's own folders, and an unset one stays unset", () => {
  expect(cleaned('')).toBe('/usr/bin:/bin');
  expect(cleaned('.:')).toBe('/usr/bin:/bin');
  const env: NodeJS.ProcessEnv = {};
  cleanPath(env);
  expect(env).toEqual({});
});

test('only absolute parts are searched', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'flux-path-'));
  writeFileSync(join(cwd, 'flux-local'), '#!/bin/sh\necho local\n');
  chmodSync(join(cwd, 'flux-local'), 0o755);
  const env: NodeJS.ProcessEnv = { PATH: ':/usr/bin:/bin' };
  const run = (): string =>
    execFileSync('/bin/sh', ['-c', 'flux-local 2>/dev/null || echo none'], {
      cwd,
      env,
      encoding: 'utf8',
    }).trim();
  expect(run()).toBe('local');
  cleanPath(env);
  expect(run()).toBe('none');
});
