import { guards } from '@flux/protocol';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { heldSignIn } from './held-sign-in.ts';

// The `--settings` file one Claude start is given: Flux's hooks and the held sign-in
// (held-sign-in.ts). A file only this user can read and not the JSON on the command line, which
// every program on the box can see: a held value can be the operator's key. It lives as long as
// its process. A daemon that was killed leaves its last ones, so each start of the daemon clears
// the folder. A file that cannot be written throws: Claude never starts without it.

export interface StartSettings {
  path: string;
  remove: () => void;
}

const folder = (dataDir: string): string => join(dataDir, 'agent-settings');

const clear = (dir: string): void => {
  rmSync(dir, { recursive: true, force: true });
};

// Only a daemon has a data directory to name; a caller without one gets a folder of its own.
const elsewhere = (): string => join(tmpdir(), `flux-agent-settings-${process.pid}`);

// Claude hands its settings' variables on to the commands it runs, where a name held empty is not
// the same as one not set: it would win over a project's `.env`. So a hook of Flux's own takes the
// names the operator did not set out again for those commands. Claude runs it at a start, a resume
// and after a compaction, and reads the file it writes to before each command.
const unsetHook = (names: string[]): { hooks: { type: 'command'; command: string }[] } => {
  const line = `printf '%s\\n' 'unset ${names.join(' ')}' >> "$CLAUDE_ENV_FILE"`;
  return { hooks: [{ type: 'command', command: `[ -z "$CLAUDE_ENV_FILE" ] || ${line}` }] };
};

const write = (
  dir = elsewhere(),
  env: NodeJS.ProcessEnv = process.env,
  hooks = '{}',
): StartSettings => {
  const parsed: unknown = JSON.parse(hooks);
  const given = guards.isRecord(parsed) && guards.isRecord(parsed['hooks']) ? parsed['hooks'] : {};
  const held = heldSignIn(env);
  const settings = {
    ...held.settings,
    hooks: { ...given, SessionStart: [unsetHook(held.unset)] },
  };
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${randomUUID()}.json`);
  writeFileSync(path, JSON.stringify(settings), { mode: 0o600, flag: 'wx' });
  return {
    path,
    remove: () => {
      rmSync(path, { force: true });
    },
  };
};

export const startSettings: {
  folder: typeof folder;
  clear: typeof clear;
  write: typeof write;
} = { folder, clear, write };
