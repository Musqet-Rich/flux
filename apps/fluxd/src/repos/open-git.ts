import { dirname } from 'node:path';

import { findProgram } from '../find-program.ts';
import { type Ran, runProgram, type RunOptions } from './run-program.ts';

export interface GitRun extends Partial<Pick<RunOptions, 'within' | 'quietFor'>> {
  // More for its environment.
  readonly mark?: Readonly<Record<string, string>>;
}

export interface Git {
  // In this folder, which has to be the repo itself: none above it is taken in its place.
  readonly run: (folder: string, args: readonly string[], how?: GitRun) => Promise<Ran>;
  // What ssh makes of a host: another one, if it is an alias.
  readonly hostOf: (alias: string) => Promise<string>;
  // Ends all that runs, and lets nothing start any more.
  readonly close: () => void;
}

export interface GitOptions {
  // Of the person: the same keys, helpers and settings as in a terminal.
  readonly env: Readonly<Record<string, string | undefined>>;
}

// What something that git itself had started would hand on: another repo than the one that is meant.
const selectors = new Set([
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_INDEX_VERSION',
  'GIT_PREFIX',
  'GIT_COMMON_DIR',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_NAMESPACE',
  'GIT_CONFIG_PARAMETERS',
]);

// Nothing may ask in a place where nobody looks, and what git says has to be in one language.
const unasked = {
  LC_ALL: 'C',
  LANGUAGE: '',
  GIT_TERMINAL_PROMPT: '0',
  GIT_ASKPASS: '',
  SSH_ASKPASS_REQUIRE: 'never',
  GCM_INTERACTIVE: 'never',
};

const settings = [
  // A hook of the repo could hang, or run code before anybody has agreed to who pays.
  'core.hooksPath=/dev/null',
  'core.fsmonitor=false',
  'credential.interactive=false',
  // They would go on by themselves after git has ended.
  'gc.auto=0',
  'maintenance.auto=false',
].flatMap((setting) => ['-c', setting]);

const short = 10_000;

// These do not let anybody in under the name that people know them by, but only here.
const behindFirewalls = new Map([
  ['ssh.github.com', 'github.com'],
  ['altssh.gitlab.com', 'gitlab.com'],
  ['altssh.bitbucket.org', 'bitbucket.org'],
]);

// The one place that starts git, and the ssh that knows the person's aliases.
export const openGit = ({ env: given }: GitOptions): Git => {
  const env = Object.fromEntries(
    Object.entries(given).flatMap(([name, value]) =>
      value === undefined || selectors.has(name) ? [] : [[name, value]],
    ),
  );
  const ending = new AbortController();
  const { signal } = ending;
  const missing: Ran = { how: 'missing', code: null, output: '', said: '' };
  return {
    run: (folder, args, { mark = {}, within = short, quietFor } = {}) => {
      const program = findProgram('git', env['PATH']);
      if (program === undefined) return Promise.resolve(missing);
      return runProgram(program, [...settings, ...args], {
        folder,
        env: { ...env, ...unasked, GIT_CEILING_DIRECTORIES: dirname(folder), ...mark },
        within,
        ...(quietFor !== undefined && { quietFor }),
        signal,
      });
    },
    hostOf: async (alias) => {
      const program = findProgram('ssh', env['PATH']);
      if (program === undefined || alias.startsWith('-')) return alias;
      const { output } = await runProgram(program, ['-G', '--', alias], {
        folder: '/',
        env,
        within: short,
        signal,
      });
      const host = /^hostname (?<host>\S+)$/mu.exec(output)?.groups?.['host'] ?? alias;
      return behindFirewalls.get(host.toLowerCase()) ?? host;
    },
    close: () => {
      ending.abort();
    },
  };
};
