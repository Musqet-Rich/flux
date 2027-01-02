import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export interface Answer {
  readonly ok: boolean;
  readonly out: string;
  readonly error: string;
}

export type AskSystemd = (program: string, ...args: readonly string[]) => Answer;

// Asks the systemd of this user. A shell that is not that of a login, such as one of `su`, lacks the variable by
// which it is found, or has that of somebody else.
export const askSystemd = (uid: number): AskSystemd => {
  const folder = `/run/user/${String(uid)}`;
  const env = {
    ...process.env,
    LC_ALL: 'C',
    ...(existsSync(folder) && { XDG_RUNTIME_DIR: folder }),
  };
  return (program, ...args) => {
    const { status, stdout, stderr, error } = spawnSync(program, args, { encoding: 'utf8', env });
    if (error) return { ok: false, out: '', error: `${program} could not be started` };
    return { ok: status === 0, out: stdout, error: stderr.trim() };
  };
};
