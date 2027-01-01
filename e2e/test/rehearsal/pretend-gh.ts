import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// What `gh.ts` says to `gh --version`.
const itself = 'the pretend gh';

// Asks the `gh` that this environment leads to who it is, which reaches nothing whoever it is. A program
// that cannot be run is passed over for the next one on the PATH, and that may be the real one.
const checkIt = (env: NodeJS.ProcessEnv): void => {
  let said: string;
  try {
    said = execFileSync('gh', ['--version'], { env, encoding: 'utf8', stdio: 'pipe' }).trim();
  } catch {
    said = 'nothing';
  }
  if (said === itself) return;
  throw new TypeError(
    `"gh" is not the pretend one here, so nothing is asked of it. It says: ${said}`,
  );
};

// Puts a program `gh` in this folder that keeps its GitHub in `kept`. Gives the variables with which it is
// found first. With them a real `gh` would have no sign-in, and where no address is given none either.
const make = (folder: string, kept: string): Record<string, string> => {
  const [programs, settings] = [join(folder, 'programs'), join(folder, 'no-settings')];
  mkdirSync(programs);
  mkdirSync(settings);
  const line = `#!/bin/sh\nexec '${process.execPath}' '${join(import.meta.dirname, 'gh.ts')}' '${kept}' "$@"\n`;
  writeFileSync(join(programs, 'gh'), line, { mode: 0o755 });
  return {
    PATH: `${programs}:${process.env['PATH'] ?? ''}`,
    GH_TOKEN: 'made-up', // secrets-allow: it is no token
    GH_CONFIG_DIR: settings,
    GH_HOST: 'none.invalid',
  };
};

export const pretendGh = { itself, checkIt, make };
