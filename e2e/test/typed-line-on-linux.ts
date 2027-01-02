import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { emptyFolder } from './empty-folder.ts';
import type { Installed } from './install-fluxd.ts';
import { offeredRelease } from './offered-release.ts';
import { systemdHere } from './systemd-here.ts';

// The line that installs fluxd into the home folder of this machine, as everybody has it.
const program = join(homedir(), '.local/share/fluxd');
const link = join(homedir(), '.local/bin/fluxd');

export interface TypedLine {
  readonly data: string;
  readonly env: NodeJS.ProcessEnv;
  // Types the line, and gives what it said.
  readonly type: () => Promise<string>;
  readonly installed: Pick<Installed, 'fluxd'>;
}

const forTest = async (t: TestContext): Promise<TypedLine> => {
  const data = join(await emptyFolder(t), 'data');
  const offered = await offeredRelease(t, '3.0.0-rc.1', await emptyFolder(t), systemdHere.guard);
  systemdHere.endAfter(t);
  t.after(() => {
    for (const path of [link, program]) rmSync(path, { recursive: true, force: true });
  });
  const env = { ...process.env, FLUXD_DATA: data };
  const type = async (): Promise<string> => {
    const { code, said } = await offered.type(env);
    assert.equal(code, 0, said);
    return said;
  };
  const installed: TypedLine['installed'] = {
    fluxd: (...args) => {
      const { status, stdout, stderr } = spawnSync(link, args, { encoding: 'utf8', env });
      return { status, said: `${stdout}${stderr}` };
    },
  };
  return { data, env, type, installed };
};

export const typedLine = { program, link, forTest };
