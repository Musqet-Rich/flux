import { execFileSync } from 'node:child_process';

// Runs git in this folder and gives what it says. While git runs a hook, its variables name the
// repo of that hook, and git would take that one, whatever folder it is started in.
export const gitIn = (folder: string, ...args: readonly string[]): string => {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  return execFileSync('git', args, { cwd: folder, env, encoding: 'utf8' });
};
