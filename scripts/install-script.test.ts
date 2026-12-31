import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { trustedKeys } from '../apps/fluxd/src/release/trusted-keys.ts';
import { releaseSource } from '../apps/fluxd/src/update/release-source.ts';
import { BuildError } from './build-error.ts';
import { installScript } from './install-script.ts';
import { builtScript, elsewhere } from './test/build-elsewhere.ts';

const root = join(import.meta.dirname, '..');
const version = '3.0.0-rc.1';

let top = '';
beforeEach(() => {
  top = realpathSync(mkdtempSync(join(tmpdir(), 'flux3-script-')));
});
afterEach(() => {
  rmSync(top, { recursive: true });
});

test('whoever signs builds the same install.sh, byte for byte, in a checkout elsewhere', async () => {
  const { script, files } = await builtScript(root, top);
  const other = await builtScript(elsewhere(files, top), top);
  expect(files.length).toBeGreaterThan(50);
  expect(other.files).not.toEqual(files);
  expect(other.script).toBe(script);

  expect(script).toContain(releaseSource.files);
  for (const key of trustedKeys) expect(script).toContain(key.split('\n')[1]);
  expect(script).not.toContain(root);
  // What the tests give to an entry of their own.
  expect(script).not.toContain('INSTALL_TEST');
  expect(script.endsWith('\n{ install_fluxd "$@"; }\n')).toBe(true);
}, 20_000);

const parts = { version, node: '24.11.0', starter: 'starter $1 `x`\n', installer: 'a\n' };

test('each file is in it as it is', () => {
  const text = installScript({ ...parts, installer: "'\\n' $& $1 STARTER\nVERSION\n" });
  expect(text).toContain("<<'END_OF_STARTER' || exit 1\nstarter $1 `x`\nEND_OF_STARTER\n");
  expect(text).toContain("'\\n' $& $1 STARTER\nVERSION\nEND_OF_INSTALLER\n");
});

test.each(['a\nEND_OF_INSTALLER\nrm\n', 'no end of the line', 'a\0\n'])(
  'a file that a shell would not read as it is does not go in: %j',
  (installer) => {
    expect(() => installScript({ ...parts, installer })).toThrow(BuildError);
  },
);

test('the frame around the two files is a shell script without a fault', () => {
  const script = installScript({ ...parts, starter: 'exit 0\n' });
  expect(execFileSync('/bin/sh', ['-n'], { input: script }).toString()).toBe('');
});
