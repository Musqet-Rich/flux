import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'vitest';

import { whatsNew } from './whats-new.ts';
import { whatsNewRelease } from './whats-new-release.ts';

// ADR 0051: the release notes open with the cut version's section. scripts/whats-new.mjs, four
// directories up from apps/daemon/src/help/, is run for real under plain Node, as the release
// workflow runs it (the precedent is update/manifest-only.test.ts).
const script = fileURLToPath(new URL('../../../../scripts/whats-new.mjs', import.meta.url));

const run = (args: string[]) =>
  spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

test('the release notes take exactly the version cut, or nothing', () => {
  const sections = [
    { version: '1.6.0', bullets: ['six a', 'six b'] },
    { version: '1.2.0', bullets: [] },
  ];
  expect(whatsNewRelease('1.6.0', sections)).toBe("## What's new\n\n- six a\n- six b\n");
  expect(whatsNewRelease('1.9.0', sections)).toBeNull();
  expect(whatsNewRelease('1.2.0', sections)).toBeNull();
});

test('the script prints the section of a version the source has', () => {
  const { version } = whatsNew[0] as { version: string };
  const result = run([version]);
  expect(result.status).toBe(0);
  expect(result.stdout).toBe(whatsNewRelease(version, whatsNew));
  expect(result.stdout.startsWith("## What's new\n\n- ")).toBe(true);
});

test('the script fails, saying what to do, for a version with no section', () => {
  const result = run(['0.0.1']);
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain("no what's-new section for 0.0.1");
  expect(result.stderr).toContain('rename Unreleased to 0.0.1');
});

test('the script with no version prints its usage and fails', () => {
  const result = run([]);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('usage: node scripts/whats-new.mjs <X.Y.Z>');
});
