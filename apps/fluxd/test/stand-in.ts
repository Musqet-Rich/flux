import { readFileSync } from 'node:fs';
import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, vi } from 'vitest';

import { fakeProgram } from './fake-program.ts';
import { isAlive } from './open-app.ts';
import { tempFolder } from './temp-folder.ts';

// A folder for the PATH with a program `claude` in it, a script of the shell.
export const scriptAsClaude = async (script: string): Promise<{ bin: string; program: string }> => {
  const bin = await tempFolder();
  const program = join(bin, 'claude');
  await writeFile(program, `#!/bin/sh\n${script}\n`);
  await chmod(program, 0o755);
  return { bin, program };
};

// One that does all that Flux needs. `before`: what the script does first.
export const goodClaude = (before = ''): ReturnType<typeof scriptAsClaude> =>
  scriptAsClaude(`${before}\nFAKE_GOOD=1 exec '${fakeProgram}' "$@"`);

const answers = {
  version: '',
  start: `[ "$1" = --version ] && echo '2.1.358 (Claude Code)' && exit 0`,
};

export interface HangingClaude {
  readonly bin: string;
  readonly program: string;
  // Until it has been asked something that it hangs at.
  readonly hangs: () => Promise<void>;
  // Those of its processes that still run.
  readonly alive: () => number[];
}

// One that hangs from the first question on, or at all but its version. It ignores being told to
// end. Or one that gets ready, which takes two answers, and then gives no more.
export const hangingClaude = async (
  from: keyof typeof answers | 'answers',
): Promise<HangingClaude> => {
  // Far longer than any test waits, and not for ever: a run that is stopped halfway ends nobody.
  const hang = `trap '' TERM\necho $$ >> "$(dirname "$0")/hangs"\nfor i in $(seq 600); do sleep 0.1; done`;
  const { bin, program } = await (from === 'answers'
    ? goodClaude('export FAKE_ANSWERS=2 FAKE_UNANSWERED="$(dirname "$0")/hangs"')
    : scriptAsClaude(`${answers[from]}\n${hang}`));
  const pids = (): number[] =>
    readFileSync(join(bin, 'hangs'), 'utf8').trim().split('\n').map(Number);
  return {
    bin,
    program,
    hangs: () =>
      vi.waitFor(
        () => {
          // It can be there and still be empty.
          expect(pids()[0]).toBeGreaterThan(0);
        },
        { timeout: 10_000 },
      ),
    alive: () => pids().filter((pid) => isAlive(pid)),
  };
};
