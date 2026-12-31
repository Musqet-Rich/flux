import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { startSettings } from './start-settings.ts';

const sh = (script: string, extra: Record<string, string>): string =>
  execFileSync('/bin/sh', ['-c', script], {
    env: { PATH: '/usr/bin:/bin', ...extra },
    encoding: 'utf8',
  });

// Run as Claude runs it: the hook appends to the file it is given, and each command starts with it.
test("an agent's commands see the operator's own names, and not those held empty", () => {
  const dir = mkdtempSync(join(tmpdir(), 'flux-settings-'));
  const env = { HOME: dir, ANTHROPIC_BASE_URL: 'http://own.example' };
  const { path } = startSettings.write(dir, env);
  const written = JSON.parse(readFileSync(path, 'utf8')) as {
    env: Record<string, string>;
    hooks: { SessionStart: [{ hooks: [{ command: string }] }] };
  };
  const [{ hooks }] = written.hooks.SessionStart;
  const file = join(dir, 'env-file');
  sh(hooks[0].command, { CLAUDE_ENV_FILE: file });
  const seen = sh(`. '${file}'; env`, written.env);
  expect(seen).toContain('ANTHROPIC_BASE_URL=http://own.example');
  expect(seen).not.toMatch(/ANTHROPIC_API_KEY|CLAUDE_SECURESTORAGE_CONFIG_DIR|HTTPS_PROXY/u);
  // Without such a file it does nothing, and does not fail.
  expect(sh(hooks[0].command, {})).toBe('');
});
